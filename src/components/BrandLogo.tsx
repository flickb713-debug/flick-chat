import React from 'react';

interface BrandLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  showWordmark?: boolean;
  layout?: 'horizontal' | 'stacked';
  responsiveWordmark?: boolean;
  className?: string;
}

const EMBLEM_SIZE: Record<NonNullable<BrandLogoProps['size']>, { box: string; emoji: string }> = {
  xs: { box: 'w-7 h-7 rounded-lg', emoji: 'text-sm' },
  sm: { box: 'w-9 h-9 rounded-xl', emoji: 'text-base' },
  md: { box: 'w-11 h-11 rounded-2xl', emoji: 'text-xl' },
  lg: { box: 'w-20 h-20 rounded-[24px]', emoji: 'text-3xl sm:text-4xl' },
  xl: { box: 'w-28 h-28 sm:w-32 sm:h-32 rounded-[32px]', emoji: 'text-5xl sm:text-6xl' },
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
  const currentEmblem = EMBLEM_SIZE[size];

  return (
    <div
      className={`inline-flex items-center ${
        isStacked ? 'flex-col gap-3 text-center' : 'flex-row gap-2.5 sm:gap-3'
      } ${className}`}
    >
      {/* Cinematic Aesthetic Shark Emblem */}
      <div
        className={`relative ${currentEmblem.box} bg-gradient-to-br from-[#18181C] to-[#0A0A0C] border border-[#292932] shadow-[0_4px_16px_rgba(220,38,38,0.25)] flex items-center justify-center shrink-0 overflow-hidden`}
      >
        <span
          className={`select-none filter drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)] ${currentEmblem.emoji} transform hover:scale-110 transition-transform duration-200`}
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
