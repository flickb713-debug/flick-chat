import React, { useEffect, useRef, useState } from 'react';
import { isSafeMediaUrl } from '../lib/validation';
import type { UserStatus } from '../types/flick';

export type AvatarSizeToken = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'hero';

export interface AnimatedAvatarDecorationProps {
  avatarUrl?: string | null;
  decorationId?: string | null;
  size?: number | AvatarSizeToken;
  fitWithinPx?: number;
  animated?: boolean;
  centerMode?: 'avatar' | 'transparent';
  name?: string;
  shape?: 'circle' | 'rounded';
  status?: UserStatus;
  showStatus?: boolean;
  ring?: boolean;
  className?: string;
}

type DecorationIdKey =
  | 'christmas_wreath'
  | 'frozen_icicles'
  | 'snow_forest'
  | 'cozy_winter'
  | 'snow_queen'
  | 'frozen_glass'
  | 'snowman_party'
  | 'inferno_aura'
  | 'thunder_soul'
  | 'angel_wings'
  | 'sakura_dream'
  | 'frost_phantom'
  | 'divine_crown'
  | 'galaxy_soul'
  | 'dragon_spirit'
  | 'cyber_phantom';

interface DecorationFrameConfig {
  id: DecorationIdKey;
  imageUrl: string;
  label: string;
  overlayScale: number;
  offsetXPct: number;
  offsetYPct: number;
  innerCutoutPct: number;
  animClass: string;
  motionClass: string;
}

const DECORATION_FRAME_MAP: Record<DecorationIdKey, DecorationFrameConfig> = {
  christmas_wreath: {
    id: 'christmas_wreath',
    imageUrl: '/assets/decorations/christmas_wreath.png',
    label: 'Christmas Wreath',
    overlayScale: 1.54,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 65,
    animClass: 'fc-dec-anim-wreath',
    motionClass: 'fc-dec-motion-wreath',
  },
  frozen_icicles: {
    id: 'frozen_icicles',
    imageUrl: '/assets/decorations/frozen_icicles.png',
    label: 'Frozen Icicles',
    overlayScale: 1.98,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 50,
    animClass: 'fc-dec-anim-icicles',
    motionClass: 'fc-dec-motion-icicles',
  },
  snow_forest: {
    id: 'snow_forest',
    imageUrl: '/assets/decorations/snow_forest.png',
    label: 'Snow Forest',
    overlayScale: 1.76,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 56,
    animClass: 'fc-dec-anim-forest',
    motionClass: 'fc-dec-motion-forest',
  },
  cozy_winter: {
    id: 'cozy_winter',
    imageUrl: '/assets/decorations/cozy_winter.png',
    label: 'Cozy Winter',
    overlayScale: 2.15,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 46,
    animClass: 'fc-dec-anim-cozy',
    motionClass: 'fc-dec-motion-cozy',
  },
  snow_queen: {
    id: 'snow_queen',
    imageUrl: '/assets/decorations/snow_queen.png',
    label: 'Snow Queen',
    overlayScale: 1.78,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 56,
    animClass: 'fc-dec-anim-snowqueen',
    motionClass: 'fc-dec-motion-snowqueen',
  },
  frozen_glass: {
    id: 'frozen_glass',
    imageUrl: '/assets/decorations/frozen_glass.png',
    label: 'Frozen Glass',
    overlayScale: 1.6,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 62,
    animClass: 'fc-dec-anim-frozenglass',
    motionClass: 'fc-dec-motion-frozenglass',
  },
  snowman_party: {
    id: 'snowman_party',
    imageUrl: '/assets/decorations/snowman_party.png',
    label: 'Snowman Party',
    overlayScale: 1.46,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 68,
    animClass: 'fc-dec-anim-snowman',
    motionClass: 'fc-dec-motion-snowman',
  },
  inferno_aura: {
    id: 'inferno_aura',
    imageUrl: '/assets/decorations/inferno_aura.png',
    label: 'Inferno Aura',
    overlayScale: 2.48,
    offsetXPct: 0,
    offsetYPct: 1.8,
    innerCutoutPct: 39,
    animClass: 'fc-dec-anim-inferno',
    motionClass: 'fc-dec-motion-inferno',
  },
  thunder_soul: {
    id: 'thunder_soul',
    imageUrl: '/assets/decorations/thunder_soul.png',
    label: 'Thunder Soul',
    overlayScale: 1.54,
    offsetXPct: -3.2,
    offsetYPct: 0,
    innerCutoutPct: 65,
    animClass: 'fc-dec-anim-thunder',
    motionClass: 'fc-dec-motion-thunder',
  },
  angel_wings: {
    id: 'angel_wings',
    imageUrl: '/assets/decorations/angel_wings.png',
    label: 'Angel Wings',
    overlayScale: 1.86,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 54,
    animClass: 'fc-dec-anim-angel',
    motionClass: 'fc-dec-motion-angel',
  },
  sakura_dream: {
    id: 'sakura_dream',
    imageUrl: '/assets/decorations/sakura_dream.png',
    label: 'Sakura Dream',
    overlayScale: 1.5,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 66,
    animClass: 'fc-dec-anim-sakura',
    motionClass: 'fc-dec-motion-sakura',
  },
  frost_phantom: {
    id: 'frost_phantom',
    imageUrl: '/assets/decorations/frost_phantom.png',
    label: 'Frost Phantom',
    overlayScale: 1.65,
    offsetXPct: -0.1,
    offsetYPct: 0,
    innerCutoutPct: 60,
    animClass: 'fc-dec-anim-frost',
    motionClass: 'fc-dec-motion-frost',
  },
  divine_crown: {
    id: 'divine_crown',
    imageUrl: '/assets/decorations/divine_crown.png',
    label: 'Divine Crown',
    overlayScale: 2.45,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 39,
    animClass: 'fc-dec-anim-crown',
    motionClass: 'fc-dec-motion-crown',
  },
  galaxy_soul: {
    id: 'galaxy_soul',
    imageUrl: '/assets/decorations/galaxy_soul.png',
    label: 'Galaxy Soul',
    overlayScale: 1.44,
    offsetXPct: -1.2,
    offsetYPct: 0.8,
    innerCutoutPct: 69,
    animClass: 'fc-dec-anim-galaxy',
    motionClass: 'fc-dec-motion-galaxy',
  },
  dragon_spirit: {
    id: 'dragon_spirit',
    imageUrl: '/assets/decorations/dragon_spirit.png',
    label: 'Dragon Spirit',
    overlayScale: 1.94,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 51,
    animClass: 'fc-dec-anim-dragon',
    motionClass: 'fc-dec-motion-dragon',
  },
  cyber_phantom: {
    id: 'cyber_phantom',
    imageUrl: '/assets/decorations/cyber_phantom.png',
    label: 'Cyber Phantom',
    overlayScale: 2.12,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 47,
    animClass: 'fc-dec-anim-cyber',
    motionClass: 'fc-dec-motion-cyber',
  },
};

export function isSupportedDecorationId(decorationId?: string | null): boolean {
  if (!decorationId) return false;
  return Object.prototype.hasOwnProperty.call(DECORATION_FRAME_MAP, decorationId.trim());
}

const TOKEN_TO_PX: Record<AvatarSizeToken, number> = {
  xs: 28,
  sm: 36,
  md: 44,
  lg: 56,
  xl: 80,
  '2xl': 116,
  hero: 156,
};

const STATUS_COLOR: Record<UserStatus, string> = {
  online: 'bg-white',
  away: 'bg-[#B3B3B3]',
  dnd: 'bg-[#FF3333]',
  offline: 'bg-[#525252]',
};

function resolveSizePx(size: number | AvatarSizeToken | undefined): number {
  if (typeof size === 'number' && Number.isFinite(size) && size > 0) {
    return Math.round(size);
  }
  if (typeof size === 'string' && size in TOKEN_TO_PX) {
    return TOKEN_TO_PX[size as AvatarSizeToken];
  }
  return TOKEN_TO_PX.md;
}

const DecorationAmbientLayer: React.FC<{
  config: DecorationFrameConfig;
}> = ({ config }) => {
  const ringMask = `radial-gradient(closest-side circle, transparent 0% ${config.innerCutoutPct}%, black ${config.innerCutoutPct + 3}% 86%, transparent 98%)`;

  switch (config.id) {
    case 'christmas_wreath':
      return (
        <>
          <span className="fc-fx-holiday-light fc-fx-holiday-light-1" />
          <span className="fc-fx-holiday-light fc-fx-holiday-light-2" />
          <span className="fc-fx-holiday-light fc-fx-holiday-light-3" />
          <span className="fc-fx-holiday-light fc-fx-holiday-light-4" />
        </>
      );

    case 'frozen_icicles':
      return (
        <>
          <span className="fc-fx-snow fc-fx-snow-1" />
          <span className="fc-fx-snow fc-fx-snow-2" />
          <span className="fc-fx-snow fc-fx-snow-3" />
          <span className="fc-fx-ice fc-fx-ice-1" />
        </>
      );

    case 'snow_forest':
      return (
        <>
          <span className="fc-fx-snow fc-fx-snow-1" />
          <span className="fc-fx-snow fc-fx-snow-2" />
          <span className="fc-fx-snow fc-fx-snow-3" />
          <span className="fc-fx-snow fc-fx-snow-4" />
        </>
      );

    case 'cozy_winter':
      return (
        <>
          <span className="fc-fx-snow fc-fx-snow-2" />
          <span className="fc-fx-mote fc-fx-mote-1" />
          <span className="fc-fx-mote fc-fx-mote-2" />
          <span className="fc-fx-snow fc-fx-snow-4" />
        </>
      );

    case 'snow_queen':
      return (
        <>
          <span className="fc-fx-ice fc-fx-ice-1" />
          <span className="fc-fx-ice fc-fx-ice-2" />
          <span className="fc-fx-snow fc-fx-snow-3" />
          <span className="fc-fx-ice fc-fx-ice-4" />
        </>
      );

    case 'frozen_glass':
      return (
        <span
          className="absolute inset-0 rounded-full overflow-hidden pointer-events-none"
          style={{
            WebkitMaskImage: ringMask,
            maskImage: ringMask,
          }}
        >
          <span className="fc-fx-ice-shimmer" />
        </span>
      );

    case 'snowman_party':
      return (
        <>
          <span className="fc-fx-snow fc-fx-snow-1" />
          <span className="fc-fx-snow fc-fx-snow-3" />
          <span className="fc-fx-snow fc-fx-snow-4" />
        </>
      );

    case 'inferno_aura':
      return (
        <>
          <span className="fc-fx-ember fc-fx-ember-1" />
          <span className="fc-fx-ember fc-fx-ember-2" />
          <span className="fc-fx-ember fc-fx-ember-3" />
          <span className="fc-fx-ember fc-fx-ember-4" />
        </>
      );

    case 'thunder_soul':
      return (
        <>
          <span className="fc-fx-spark-bolt fc-fx-spark-bolt-1" />
          <span className="fc-fx-spark-bolt fc-fx-spark-bolt-2" />
          <span className="fc-fx-spark-bolt fc-fx-spark-bolt-3" />
        </>
      );

    case 'angel_wings':
      return (
        <>
          <span className="fc-fx-mote fc-fx-mote-1" />
          <span className="fc-fx-mote fc-fx-mote-2" />
          <span className="fc-fx-mote fc-fx-mote-3" />
          <span className="fc-fx-mote fc-fx-mote-4" />
        </>
      );

    case 'sakura_dream':
      return (
        <>
          <span className="fc-fx-petal fc-fx-petal-1" />
          <span className="fc-fx-petal fc-fx-petal-2" />
          <span className="fc-fx-petal fc-fx-petal-3" />
          <span className="fc-fx-petal fc-fx-petal-4" />
        </>
      );

    case 'frost_phantom':
      return (
        <>
          <span className="fc-fx-ice fc-fx-ice-1" />
          <span className="fc-fx-ice fc-fx-ice-2" />
          <span className="fc-fx-ice fc-fx-ice-3" />
          <span className="fc-fx-ice fc-fx-ice-4" />
        </>
      );

    case 'divine_crown':
      return (
        <span
          className="absolute inset-0 rounded-full overflow-hidden pointer-events-none"
          style={{
            WebkitMaskImage: ringMask,
            maskImage: ringMask,
          }}
        >
          <span className="fc-fx-crown-shimmer" />
        </span>
      );

    case 'galaxy_soul':
      return (
        <span className="absolute inset-0 pointer-events-none fc-fx-galaxy-orbit">
          <span className="fc-fx-star fc-fx-star-1" />
          <span className="fc-fx-star fc-fx-star-2" />
          <span className="fc-fx-star fc-fx-star-3" />
          <span className="fc-fx-star fc-fx-star-4" />
        </span>
      );

    case 'dragon_spirit':
      return (
        <>
          <span className="fc-fx-chi-orb fc-fx-chi-orb-1" />
          <span className="fc-fx-chi-orb fc-fx-chi-orb-2" />
          <span className="fc-fx-chi-orb fc-fx-chi-orb-3" />
        </>
      );

    case 'cyber_phantom':
      return (
        <span
          className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none"
          style={{
            WebkitMaskImage: ringMask,
            maskImage: ringMask,
          }}
        >
          <span className="fc-fx-cyber-scan" />
        </span>
      );

    default:
      return null;
  }
};

export const AnimatedAvatarDecoration: React.FC<AnimatedAvatarDecorationProps> = ({
  avatarUrl,
  decorationId,
  size = 'md',
  fitWithinPx,
  animated = true,
  centerMode = 'avatar',
  name = 'Player',
  shape = 'circle',
  status,
  showStatus = false,
  ring = false,
  className = '',
}) => {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [inViewport, setInViewport] = useState(true);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const requestedPx = resolveSizePx(size);
  const normalizedDecId = (decorationId ?? '').trim();
  const frameConfig = isSupportedDecorationId(normalizedDecId)
    ? DECORATION_FRAME_MAP[normalizedDecId as DecorationIdKey]
    : null;
  const hasDecoration = frameConfig !== null;
  const isTransparentCenter = centerMode === 'transparent';
  const safeSrc = !isTransparentCenter && !failed && isSafeMediaUrl(avatarUrl) ? avatarUrl! : null;

  const rawOverlay = frameConfig ? requestedPx * frameConfig.overlayScale : requestedPx;
  const fitRatio =
    fitWithinPx && rawOverlay > fitWithinPx ? fitWithinPx / rawOverlay : 1;
  const px = Math.max(24, Math.round(requestedPx * fitRatio));
  const overlaySize = frameConfig ? Math.round(px * frameConfig.overlayScale) : Math.round(px * 1.5);

  useEffect(() => {
    setFailed(false);
    setLoaded(false);
  }, [avatarUrl]);

  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setLoaded(true);
    }
  }, [safeSrc]);

  useEffect(() => {
    if (!animated || !hasDecoration || typeof IntersectionObserver === 'undefined') return;
    const node = containerRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInViewport(entry.isIntersecting);
      },
      { rootMargin: '80px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [animated, hasDecoration]);

  const initials = (name || 'F')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  const useCircle = hasDecoration || shape === 'circle';
  const radiusClass = useCircle ? 'rounded-full' : 'rounded-xl';
  const fontSize = Math.max(10, Math.round(px * 0.34));
  const statusSize = Math.max(10, Math.min(18, Math.round(px * 0.25)));
  const animStateClass = animated
    ? inViewport
      ? 'fc-dec-animated'
      : 'fc-dec-animated fc-dec-paused'
    : 'fc-dec-static';

  return (
    <div
      ref={containerRef}
      className={`relative inline-flex items-center justify-center shrink-0 ${className}`}
      style={{ width: px, height: px }}
    >
      {!isTransparentCenter && (
        <div
          className={`relative w-full h-full ${radiusClass} overflow-hidden font-display font-bold text-white bg-[#111111] ${
            hasDecoration
              ? 'border border-black/80'
              : ring
              ? 'border-2 border-white'
              : 'border border-[#292929]'
          }`}
          style={{ fontSize }}
        >
          <span
            aria-hidden="true"
            className={`absolute inset-0 flex items-center justify-center select-none pointer-events-none transition-opacity duration-200 ${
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
              decoding="async"
              referrerPolicy="no-referrer"
              onLoad={() => setLoaded(true)}
              onError={() => {
                setFailed(true);
                setLoaded(false);
              }}
              className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-200 ${
                loaded ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}
        </div>
      )}

      {frameConfig && (
        <div
          aria-hidden="true"
          data-decoration-id={normalizedDecId}
          className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none select-none z-10 overflow-visible ${animStateClass} ${frameConfig.animClass}`}
          style={{ width: overlaySize, height: overlaySize }}
        >
          <div
            className="w-full h-full pointer-events-none select-none"
            style={
              frameConfig.offsetXPct !== 0 || frameConfig.offsetYPct !== 0
                ? { transform: `translate(${frameConfig.offsetXPct}%, ${frameConfig.offsetYPct}%)` }
                : undefined
            }
          >
            <img
              src={frameConfig.imageUrl}
              alt=""
              decoding="async"
              draggable={false}
              referrerPolicy="no-referrer"
              className={`w-full h-full object-contain object-center pointer-events-none select-none ${frameConfig.motionClass}`}
              style={{ transformOrigin: 'center center' }}
            />
          </div>
          {animated && <DecorationAmbientLayer config={frameConfig} />}
        </div>
      )}

      {!isTransparentCenter && showStatus && status && (
        <span
          title={`Status: ${status}`}
          aria-label={`Status ${status}`}
          className={`absolute z-20 rounded-full border-2 border-black ${STATUS_COLOR[status]}`}
          style={{
            width: statusSize,
            height: statusSize,
            bottom: useCircle ? 1 : -2,
            right: useCircle ? 1 : -2,
          }}
        />
      )}
    </div>
  );
};
