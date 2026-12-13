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
      {/* Cinematic Aesthetic Shark Emblem */}
      <div
        className={`relative ${EMBLEM_SIZE[size]} bg-gradient-to-br from-[#18181C] to-[#0A0A0C] border border-[#292932] shadow-[0_4px_16px_rgba(220,38,38,0.25)] flex items-center justify-center shrink-0 overflow-hidden`}
      >
        <span
          className="select-none filter drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)] text-lg sm:text-xl transform hover:scale-110 transition-transform duration-200"
          role="img"
          aria-label="Shark Emblem"
        >
          🦈
        </span>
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
