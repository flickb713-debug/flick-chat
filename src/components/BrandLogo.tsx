import React from 'react';

interface BrandLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  showWordmark?: boolean;
  layout?: 'horizontal' | 'stacked';
  responsiveWordmark?: boolean;
  className?: string;
}

const EMBLEM_SIZE: Record<NonNullable<BrandLogoProps['size']>, string> = {
  xs: 'w-7 h-7 rounded-lg',
  sm: 'w-9 h-9 rounded-xl',
  md: 'w-11 h-11 rounded-2xl',
  lg: 'w-16 h-16 rounded-[20px]',
  xl: 'w-24 h-24 rounded-[28px]',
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
  const isStacked = layout === 'stacked';
  const showTagline = size === 'lg' || size === 'xl';

  return (
    <div
      className={`inline-flex items-center ${
        isStacked ? 'flex-col gap-3 text-center' : 'flex-row gap-2.5 sm:gap-3'
      } ${className}`}
    >
      {/* Monochrome Black & White Gaming Emblem */}
      <div
        className={`relative ${EMBLEM_SIZE[size]} bg-[#111111] border border-[#292929] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] flex items-center justify-center shrink-0 overflow-hidden`}
      >
        <svg
          viewBox="0 0 64 64"
          fill="none"
          aria-label="FLICK CHAT Logo"
          className="relative z-10 w-[84%] h-[84%]"
        >
          <defs>
            <linearGradient id="fcMonoGrad" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#B3B3B3" />
            </linearGradient>
          </defs>

          {/* Precision chamfered shield frame */}
          <path
            d="M14 9H50L55 14V44L44 55H14L9 50V14L14 9Z"
            stroke="url(#fcMonoGrad)"
            strokeOpacity="0.38"
            strokeWidth="1.6"
          />

          {/* Crisp White Geometric 'F' with angled speed cut */}
          <path
            d="M15.5 18.5H33.5L31 24H22V29.5H30L27.8 34.8H22V45.5H15.5V18.5Z"
            fill="#FFFFFF"
          />

          {/* Monochrome Flick Spark Bolt dividing F & C */}
          <path
            d="M34.5 17.5L28.5 32.5H33.5L30.2 46.5L38.8 29.8H33.4L34.5 17.5Z"
            fill="url(#fcMonoGrad)"
          />

          {/* Sharp White/Silver 'C' Arc */}
          <path
            d="M49.5 24.4C47.8 20.8 44.6 18.5 40.4 18.5C38.7 18.5 37.2 19 35.9 19.8L37.8 25.1C38.6 24.4 39.5 24.1 40.5 24.1C43.2 24.1 44.9 26.8 44.9 32C44.9 37.2 43.2 39.9 40.5 39.9C38.9 39.9 37.6 39 36.7 37.4L33.4 42.3C35.2 44.4 37.6 45.5 40.5 45.5C44.7 45.5 47.9 43.2 49.6 39.5L45.1 37.1C44.4 38.8 43.4 39.8 41.9 40.1L49.5 24.4Z"
            fill="#FFFFFF"
            fillOpacity="0.92"
          />
          <circle cx="47.5" cy="32" r="2.6" fill="#FFFFFF" />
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
