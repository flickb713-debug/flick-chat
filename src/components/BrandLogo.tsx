import React, { useId } from 'react';

interface BrandLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  showWordmark?: boolean;
  layout?: 'horizontal' | 'stacked';
  responsiveWordmark?: boolean;
  className?: string;
}

const EMBLEM_SIZE: Record<NonNullable<BrandLogoProps['size']>, { box: string; svg: string }> = {
  xs: { box: 'w-7 h-7 rounded-lg', svg: 'w-5 h-5' },
  sm: { box: 'w-9 h-9 rounded-xl', svg: 'w-7 h-7' },
  md: { box: 'w-11 h-11 rounded-2xl', svg: 'w-8 h-8' },
  lg: { box: 'w-20 h-20 rounded-[24px]', svg: 'w-15 h-15' },
  xl: { box: 'w-28 h-28 sm:w-32 sm:h-32 rounded-[32px]', svg: 'w-22 h-22 sm:w-24 sm:h-24' },
};

const WORDMARK_SIZE: Record<NonNullable<BrandLogoProps['size']>, string> = {
  xs: 'text-sm',
  sm: 'text-base',
  md: 'text-lg',
  lg: 'text-2xl',
  xl: 'text-3xl',
};

const SUBTITLE_SIZE: Record<NonNullable<BrandLogoProps['size']>, string> = {
  xs: 'text-[9px]',
  sm: 'text-[9px]',
  md: 'text-[10px]',
  lg: 'text-[11px]',
  xl: 'text-xs',
};

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  showWordmark = true,
  layout = 'horizontal',
  responsiveWordmark = false,
  className = '',
}) => {
  const rawUid = useId();
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');
  const monoGradId = `fcMonoGrad-${uid}`;
  const shadeGradId = `fcSharkShade-${uid}`;
  const crimsonGradId = `fcSharkCrimson-${uid}`;
  const clipId = `fcSharkClip-${uid}`;

  const isStacked = layout === 'stacked';
  const showTagline = size === 'lg' || size === 'xl';
  const currentEmblem = EMBLEM_SIZE[size];

  return (
    <div
      className={`inline-flex items-center ${
        isStacked ? 'flex-col gap-3 text-center' : 'flex-row gap-2.5 sm:gap-3'
      } ${className}`}
    >
      {/* Custom Vector Esports Shark Crest */}
      <div
        className={`relative ${currentEmblem.box} bg-gradient-to-br from-[#1A1A20] via-[#101014] to-[#060608] border border-[#2C2C36] ring-1 ring-inset ring-white/10 shadow-[0_6px_18px_-4px_rgba(220,38,38,0.34)] flex items-center justify-center shrink-0 overflow-hidden group`}
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none opacity-65"
          style={{
            background:
              'radial-gradient(circle at 30% 22%, rgba(255,255,255,0.12), transparent 55%), radial-gradient(circle at 75% 85%, rgba(220,38,38,0.18), transparent 55%)',
          }}
        />
        <svg
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-label="Flick Chat Shark Emblem"
          className={`relative z-10 ${currentEmblem.svg} drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)] transition-transform duration-200 group-hover:scale-105`}
        >
          <defs>
            <linearGradient id={monoGradId} x1="12" y1="10" x2="54" y2="52" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="52%" stopColor="#E4E4EA" />
              <stop offset="100%" stopColor="#9494A3" />
            </linearGradient>
            <linearGradient id={shadeGradId} x1="20" y1="26" x2="52" y2="48" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#52525E" stopOpacity="0.48" />
              <stop offset="100%" stopColor="#18181D" stopOpacity="0.72" />
            </linearGradient>
            <linearGradient id={crimsonGradId} x1="14" y1="50" x2="54" y2="44" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#DC2626" stopOpacity="0" />
              <stop offset="50%" stopColor="#EF4444" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.85" />
            </linearGradient>
            <clipPath id={clipId}>
              <path d="M58 29C53.5 23.6 45.8 19.8 35.2 19.6C31.2 14.4 27.6 10.2 23.2 8.2C24.2 13.6 25.4 17.8 27.6 20.8C22.4 22.2 18.6 25 15.8 28.2C12.8 22.2 9.8 17.6 6.2 15C8.6 21.8 10 26.8 11.4 31C9.8 36 9 40.8 8.2 44.8C11.8 42 14.6 38.8 16.8 34.8C19 36.2 21.2 37.2 22.8 37.8L21.2 42.4C23.8 40.8 25.8 39.4 27.4 38.2C26.4 44.4 24.4 50.2 22.4 55C28.8 50.8 33.2 45.8 35.6 39.8C41.8 39.8 46.8 38.8 50 37L41.8 33.8L46 32.3L47.4 33.6L49.4 31.8L51 33L53 31.1C55.4 30.6 56.9 29.9 58 29Z" />
            </clipPath>
          </defs>

          {/* Subtle crimson hydro wake */}
          <path
            d="M13 50.5C25.5 55.2 41.5 53.8 54.5 44.8"
            stroke={`url(#${crimsonGradId})`}
            strokeWidth="2.2"
            strokeLinecap="round"
          />

          {/* Primary metallic shark silhouette */}
          <path
            d="M58 29C53.5 23.6 45.8 19.8 35.2 19.6C31.2 14.4 27.6 10.2 23.2 8.2C24.2 13.6 25.4 17.8 27.6 20.8C22.4 22.2 18.6 25 15.8 28.2C12.8 22.2 9.8 17.6 6.2 15C8.6 21.8 10 26.8 11.4 31C9.8 36 9 40.8 8.2 44.8C11.8 42 14.6 38.8 16.8 34.8C19 36.2 21.2 37.2 22.8 37.8L21.2 42.4C23.8 40.8 25.8 39.4 27.4 38.2C26.4 44.4 24.4 50.2 22.4 55C28.8 50.8 33.2 45.8 35.6 39.8C41.8 39.8 46.8 38.8 50 37L41.8 33.8L46 32.3L47.4 33.6L49.4 31.8L51 33L53 31.1C55.4 30.6 56.9 29.9 58 29Z"
            fill={`url(#${monoGradId})`}
          />

          {/* Clipped sculptural countershading & dorsal highlight */}
          <g clipPath={`url(#${clipId})`}>
            <path
              d="M7 33.5C18 30.5 31 32 42.5 34.2L52 38L20 57L6 45Z"
              fill={`url(#${shadeGradId})`}
            />
            <path
              d="M23.5 9.2C29 12.2 32.5 16.2 35.2 20.4C44.5 20.8 51.8 23.8 56.8 28.4"
              stroke="#FFFFFF"
              strokeWidth="1.2"
              strokeLinecap="round"
              strokeOpacity="0.8"
            />
          </g>

          {/* Three crisp angled gill slits */}
          <path
            d="M36.8 28.2C36 30.4 36.1 32.6 37 34.4M39.3 28.5C38.6 30.5 38.7 32.5 39.5 34.1M41.7 28.9C41.1 30.6 41.2 32.2 41.9 33.5"
            stroke="#141419"
            strokeWidth="1.45"
            strokeLinecap="round"
          />

          {/* Sharp crimson predator eye */}
          <path d="M46.8 27.2L51 25.7L49.5 28.3L46.8 27.2Z" fill="#EF4444" />
          <circle cx="49.2" cy="26.8" r="0.65" fill="#FFFFFF" />
        </svg>
      </div>

      {showWordmark && (
        <div
          className={`${responsiveWordmark ? 'hidden sm:flex' : 'flex'} flex-col ${
            isStacked ? 'items-center' : 'items-start'
          } leading-none`}
        >
          <span
            className={`font-display font-bold tracking-tight whitespace-nowrap shrink-0 flex items-center gap-1.5 ${WORDMARK_SIZE[size]}`}
          >
            <span className="text-white">FLICK</span>
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-white/80" />
            <span className="text-[#B3B3B3]">CHAT</span>
          </span>
          {showTagline && (
            <span
              className={`mt-1.5 font-medium tracking-[0.22em] uppercase text-[#777777] ${SUBTITLE_SIZE[size]}`}
            >
              Gaming Squad Network
            </span>
          )}
        </div>
      )}
    </div>
  );
};
