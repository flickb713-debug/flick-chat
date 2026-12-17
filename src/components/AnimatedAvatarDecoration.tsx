import React, { useEffect, useId, useRef, useState } from 'react';
import { isSafeMediaUrl } from '../lib/validation';
import type { UserStatus } from '../types/flick';

export type AvatarSizeToken = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'hero';

export interface AnimatedAvatarDecorationProps {
  avatarUrl?: string | null;
  decorationId?: string | null;
  size?: number | AvatarSizeToken;
  animated?: boolean;
  centerMode?: 'avatar' | 'transparent';
  name?: string;
  shape?: 'circle' | 'rounded';
  status?: UserStatus;
  showStatus?: boolean;
  ring?: boolean;
  className?: string;
}

export function isSupportedDecorationId(decorationId?: string | null): boolean {
  if (!decorationId) return false;
  const normalized = decorationId.trim();
  return normalized === 'inferno_eternal_fire' || normalized === 'fire_aura';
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

/**
 * Exact Fire Aura decoration matching the user's reference artwork:
 * - Dark obsidian/maroon circular frame with crimson inner & outer metallic rims
 * - Top sweeping cel-shaded white-hot flame crest with vermilion-orange outlines
 * - Cascading left-side stylized white/crimson flames wrapping down toward 6 o'clock
 * - Bottom-right diagonal upward white-core flame tongue
 * - Bottom-center obsidian & crimson Fire Medallion with tilted orbital halo,
 *   crescent side horns, and blazing white/orange-red core flame
 * - Crisp ember & white spark particles with hollow transparent center
 */
const FireAuraSvg: React.FC<{ uid: string; animated: boolean; compact: boolean }> = ({
  uid,
  animated,
  compact,
}) => {
  const animClass = animated ? 'fc-dec-animated' : 'fc-dec-static';
  const outlineWidth = compact ? 2.4 : 2.0;

  return (
    <svg
      viewBox="0 0 200 200"
      fill="none"
      aria-hidden="true"
      className={`absolute inset-0 w-full h-full pointer-events-none select-none overflow-visible ${animClass}`}
    >
      <defs>
        {/* Warm crimson-ember outer aura halo (hollow center) */}
        <radialGradient id={`${uid}-aura-glow`} cx="50%" cy="50%" r="54%">
          <stop offset="56%" stopColor="#000000" stopOpacity="0" />
          <stop offset="68%" stopColor="#DC2626" stopOpacity="0.46" />
          <stop offset="82%" stopColor="#EA580C" stopOpacity="0.28" />
          <stop offset="93%" stopColor="#F97316" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>

        {/* Dark obsidian-maroon ring body gradient */}
        <linearGradient id={`${uid}-obsidian-band`} x1="15%" y1="10%" x2="85%" y2="90%">
          <stop offset="0%" stopColor="#140202" />
          <stop offset="48%" stopColor="#2E0505" />
          <stop offset="100%" stopColor="#0B0101" />
        </linearGradient>

        {/* Crimson metallic rim & energy sweep */}
        <linearGradient id={`${uid}-crimson-rim`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FCA5A5" />
          <stop offset="30%" stopColor="#DC2626" />
          <stop offset="68%" stopColor="#EF4444" />
          <stop offset="100%" stopColor="#991B1B" />
        </linearGradient>

        <linearGradient id={`${uid}-energy-sweep`} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#EF4444" stopOpacity="0.92" />
          <stop offset="45%" stopColor="#F97316" stopOpacity="0.88" />
          <stop offset="80%" stopColor="#FFFFFF" stopOpacity="0.94" />
          <stop offset="100%" stopColor="#DC2626" stopOpacity="0.1" />
        </linearGradient>

        {/* White-hot cel flame gradient with subtle warm blush edge */}
        <linearGradient id={`${uid}-cel-white-flame`} x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="72%" stopColor="#FFF5F5" />
          <stop offset="100%" stopColor="#FECACA" />
        </linearGradient>

        {/* Flame border / vermilion orange-red gradient */}
        <linearGradient id={`${uid}-vermilion-edge`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#F97316" />
          <stop offset="50%" stopColor="#EF4444" />
          <stop offset="100%" stopColor="#B91C1C" />
        </linearGradient>

        {/* Medallion inner flame gradient */}
        <linearGradient id={`${uid}-medallion-fire`} x1="50%" y1="100%" x2="50%" y2="0%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="52%" stopColor="#FFF1F2" />
          <stop offset="82%" stopColor="#FB923C" />
          <stop offset="100%" stopColor="#EF4444" />
        </linearGradient>

        {!compact && (
          <filter id={`${uid}-soft-mist`} x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="2.4" />
          </filter>
        )}
      </defs>

      {/* Layer 1: Outer atmospheric fire glow (strictly hollow center) */}
      <circle
        cx="100"
        cy="100"
        r="96"
        fill={`url(#${uid}-aura-glow)`}
        className="fc-inferno-aura"
      />

      {/* Layer 2: Soft outer crimson-orange ember mist behind flames */}
      <g
        className="fc-inferno-outer-flames"
        filter={compact ? undefined : `url(#${uid}-soft-mist)`}
        style={{ transformOrigin: '100px 100px' }}
      >
        <path
          d="M50 32 C26 54, 14 84, 18 118 C22 150, 44 174, 78 182"
          stroke="#EF4444"
          strokeWidth="6"
          strokeLinecap="round"
          fill="none"
          opacity="0.45"
        />
        <path
          d="M126 168 C154 156, 174 134, 184 112"
          stroke="#F97316"
          strokeWidth="5"
          strokeLinecap="round"
          fill="none"
          opacity="0.42"
        />
        <path
          d="M78 24 C108 12, 146 22, 168 48"
          stroke="#EF4444"
          strokeWidth="5"
          strokeLinecap="round"
          fill="none"
          opacity="0.45"
        />
      </g>

      {/* Layer 3: Left cascading cel-shaded white/vermilion flames (behind/hugging ring) */}
      <g className="fc-inferno-tips-b" style={{ transformOrigin: '100px 100px' }}>
        {/* Upper-left flame wisp (10 o'clock) */}
        <path
          d="M58 31 C42 42, 31 54, 24 72 C31 61, 39 54, 49 48 C41 61, 33 74, 24 91 C29 82, 35 76, 40 72 C34 90, 29 109, 32 126 C26 112, 22 97, 22 81 C18 96, 16 112, 19 128 C14 115, 12 103, 13 92 C9 110, 11 129, 19 145 C27 161, 46 174, 74 179 L80 171 C56 164, 41 151, 34 133 C42 145, 50 153, 62 159 C47 146, 39 129, 35 110 C32 91, 36 70, 48 52 C54 42, 59 36, 66 30 Z"
          fill={`url(#${uid}-cel-white-flame)`}
          stroke={`url(#${uid}-vermilion-edge)`}
          strokeWidth={outlineWidth}
          strokeLinejoin="round"
        />
        {/* Outer left stylized sharp flame spikes (8–9 o'clock) */}
        <path
          d="M17 86 C12 97, 10 107, 11 118 C14 111, 16 105, 18 100 C18 116, 21 131, 29 145 C25 130, 25 117, 27 104 C30 120, 35 133, 44 146 C38 131, 34 116, 33 98 L26 92 C23 99, 21 103, 19 107 C19 98, 19 91, 17 86 Z"
          fill={`url(#${uid}-cel-white-flame)`}
          stroke="#EF4444"
          strokeWidth={outlineWidth * 0.9}
          strokeLinejoin="round"
        />
        {/* Upper-right trailing wispy flame tail (1:30–2:30) */}
        <path
          d="M142 29 C155 34, 167 44, 176 58 C166 51, 159 47, 150 45 C159 51, 167 60, 173 72 C164 64, 156 58, 146 54 Z"
          fill={`url(#${uid}-cel-white-flame)`}
          stroke="#EF4444"
          strokeWidth={outlineWidth * 0.85}
          strokeLinejoin="round"
        />
      </g>

      {/* Layer 4: Dark Obsidian & Maroon Circular Avatar Frame (strictly hollow center r=66.5) */}
      <circle
        cx="100"
        cy="100"
        r="71.5"
        stroke={`url(#${uid}-obsidian-band)`}
        strokeWidth="10"
        fill="none"
      />
      {/* Crisp outer crimson border */}
      <circle
        cx="100"
        cy="100"
        r="76.4"
        stroke={`url(#${uid}-crimson-rim)`}
        strokeWidth="1.6"
        fill="none"
      />
      {/* Inner high-contrast glowing rim hugging the avatar circumference */}
      <circle
        cx="100"
        cy="100"
        r="66.6"
        stroke="#FCA5A5"
        strokeWidth="1.3"
        fill="none"
        opacity="0.92"
      />
      <circle
        cx="100"
        cy="100"
        r="67.8"
        stroke="#DC2626"
        strokeWidth="1.4"
        fill="none"
        opacity="0.85"
      />

      {/* Smooth rotating orbital crimson energy glint inside the obsidian band */}
      <g className="fc-inferno-energy-ring" style={{ transformOrigin: '100px 100px' }}>
        <circle
          cx="100"
          cy="100"
          r="71.5"
          stroke={`url(#${uid}-energy-sweep)`}
          strokeWidth="2.2"
          strokeDasharray="96 140 48 165"
          strokeLinecap="round"
          fill="none"
          opacity="0.72"
        />
      </g>

      {/* Reference red ink droplets inside the obsidian band (3 o'clock & 7:30) */}
      <circle cx="169" cy="92" r="3.4" fill="#DC2626" />
      <circle cx="164" cy="84" r="2.1" fill="#EF4444" />
      <circle cx="62" cy="158" r="2.0" fill="#EF4444" />

      {/* Layer 5: Top Flame Crest (overlapping top of ring) & Bottom-Right Flame Tongue */}
      <g className="fc-inferno-tips-a" style={{ transformOrigin: '100px 100px' }}>
        {/* Top sweeping cel flame crest (11 to 2 o'clock) */}
        <path
          d="M66 36 C77 25, 92 19, 108 16 C106 20, 104 23, 102 25 C115 20, 129 19, 144 25 C137 28, 133 30, 128 33 C140 31, 150 35, 160 44 C147 41, 136 42, 126 47 C121 41, 114 39, 106 41 C103 44, 101 47, 100 50 C96 44, 92 40, 86 40 C81 43, 78 46, 75 51 C73 45, 70 40, 66 36 Z"
          fill={`url(#${uid}-cel-white-flame)`}
          stroke={`url(#${uid}-vermilion-edge)`}
          strokeWidth={outlineWidth}
          strokeLinejoin="round"
        />

        {/* Bottom-right dramatic upward-thrusting stylized flame tongue (4:30 to 3:30) */}
        <path
          d="M124 159 C140 151, 153 139, 164 123 C166 127, 167 130, 168 133 C175 123, 181 114, 185 104 C185 113, 184 121, 180 128 C184 124, 188 119, 191 113 C188 128, 180 142, 167 154 C155 164, 141 169, 125 169 Z"
          fill={`url(#${uid}-cel-white-flame)`}
          stroke={`url(#${uid}-vermilion-edge)`}
          strokeWidth={outlineWidth}
          strokeLinejoin="round"
        />

        {/* Small detached cel flame petal inside bottom-left (7:30) */}
        <path
          d="M41 149 C47 146, 51 142, 54 137 C54 143, 55 147, 58 152 C52 153, 46 152, 41 149 Z"
          fill="#FFFFFF"
          stroke="#EF4444"
          strokeWidth={outlineWidth * 0.8}
          strokeLinejoin="round"
        />
      </g>

      {/* Layer 6: Bottom-Center Fire Medallion Orb (6 o'clock) */}
      <g className="fc-inferno-emblem" style={{ transformOrigin: '100px 168px' }}>
        {/* Tilted red orbital ring around medallion */}
        <ellipse
          cx="100"
          cy="168"
          rx="30"
          ry="6.8"
          transform="rotate(-8 100 168)"
          stroke="#EF4444"
          strokeWidth="1.5"
          fill="none"
          opacity="0.88"
        />

        {/* Dark obsidian sphere framed in crimson */}
        <circle
          cx="100"
          cy="168"
          r="19.5"
          fill="#0B0101"
          stroke="#DC2626"
          strokeWidth="2.4"
        />

        {/* Stylized white-to-vermilion inner swirling flame inside medallion */}
        <path
          d="M100 149 C104 155, 108 158, 107 164 C110 161, 113 158, 115 154 C116 161, 115 167, 111 172 C115 171, 117 169, 119 166 C117 175, 111 182, 100 183 C89 182, 83 174, 83 164 C85 167, 87 169, 90 170 C88 164, 89 158, 93 153 C93 156, 94 159, 96 161 C96 156, 97 152, 100 149 Z"
          fill={`url(#${uid}-medallion-fire)`}
          stroke="#EF4444"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />

        {/* Curved white/crimson crescent fangs framing lower left & right of medallion */}
        <path
          d="M81 172 C82 180, 88 186, 96 188 C90 184, 86 179, 85 173 Z"
          fill="#FFFFFF"
          stroke="#DC2626"
          strokeWidth="1.1"
        />
        <path
          d="M119 172 C118 180, 112 186, 104 188 C110 184, 114 179, 115 173 Z"
          fill="#FFFFFF"
          stroke="#DC2626"
          strokeWidth="1.1"
        />
      </g>

      {/* Layer 7: Crisp white & ember splatter sparks around upper-right, left, and bottom edges */}
      <g className="fc-inferno-sparks">
        <circle cx="152" cy="24" r={compact ? 2.4 : 2.1} fill="#FFFFFF" className="fc-spark-1" />
        <circle cx="174" cy="40" r={compact ? 2.8 : 2.5} fill="#FFF1F2" className="fc-spark-2" />
        <circle cx="182" cy="54" r={compact ? 2.1 : 1.7} fill="#FFFFFF" className="fc-spark-3" />
        <circle cx="164" cy="26" r={compact ? 1.8 : 1.4} fill="#FCA5A5" className="fc-spark-4" />
        <circle cx="42" cy="29" r={compact ? 2.2 : 1.8} fill="#FFFFFF" className="fc-spark-2" />
        <circle cx="24" cy="54" r={compact ? 2.0 : 1.6} fill="#FFF1F2" className="fc-spark-1" />
        <circle cx="14" cy="80" r={compact ? 1.8 : 1.4} fill="#FCA5A5" className="fc-spark-3" />
        <circle cx="12" cy="144" r={compact ? 1.9 : 1.5} fill="#FFFFFF" className="fc-spark-4" />
        <circle cx="178" cy="148" r={compact ? 2.1 : 1.7} fill="#FB923C" className="fc-spark-2" />
      </g>
    </svg>
  );
};

export const AnimatedAvatarDecoration: React.FC<AnimatedAvatarDecorationProps> = ({
  avatarUrl,
  decorationId,
  size = 'md',
  animated = true,
  centerMode = 'avatar',
  name = 'Player',
  shape = 'circle',
  status,
  showStatus = false,
  ring = false,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const px = resolveSizePx(size);
  const hasDecoration = isSupportedDecorationId(decorationId);
  const isTransparentCenter = centerMode === 'transparent';
  const safeSrc = !isTransparentCenter && !failed && isSafeMediaUrl(avatarUrl) ? avatarUrl! : null;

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

  const initials = (name || 'F')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  // Effective radius rules: decorated avatars force circular framing so the ring hugs smoothly
  const useCircle = hasDecoration || shape === 'circle';
  const radiusClass = useCircle ? 'rounded-full' : 'rounded-xl';
  const fontSize = Math.max(10, Math.round(px * 0.34));
  const statusSize = Math.max(10, Math.min(18, Math.round(px * 0.25)));

  // SVG viewBox is 200x200 with inner avatar edge at radius 66.6 (133.2/200 = 66.6% of box).
  // Scaling overlay to 1.50x ensures inner hole = 99.9% of avatar diameter cleanly!
  const overlaySize = Math.round(px * 1.5);
  const compact = px <= 56;

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 ${className}`}
      style={{ width: px, height: px }}
    >
      {!isTransparentCenter && (
        <div
          className={`relative w-full h-full ${radiusClass} overflow-hidden flex items-center justify-center font-display font-bold text-white bg-[#111111] ${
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

      {hasDecoration && (
        <div
          aria-hidden="true"
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none select-none z-10"
          style={{ width: overlaySize, height: overlaySize }}
        >
          <FireAuraSvg uid={uid} animated={animated} compact={compact} />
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
