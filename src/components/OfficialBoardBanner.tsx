import React from 'react';
import { Megaphone, Sparkles } from 'lucide-react';
import {
  OFFICIAL_BOARD_THEME_PRESETS,
  type OfficialBoardConfig,
} from '../lib/officialBoard';

export interface OfficialBoardBannerProps {
  config: OfficialBoardConfig;
  preview?: boolean;
  className?: string;
}

export const OfficialBoardBanner: React.FC<OfficialBoardBannerProps> = ({
  config,
  preview = false,
  className = '',
}) => {
  if (!preview && (config.status !== 'published' || config.visibility === 'hidden')) {
    return null;
  }

  const preset = OFFICIAL_BOARD_THEME_PRESETS[config.boardTheme] ?? OFFICIAL_BOARD_THEME_PRESETS.obsidian;
  const bgStyle: React.CSSProperties = {
    background: config.boardBackground || preset.background,
    color: config.boardTextColor || preset.textColor,
    borderColor: preset.borderColor,
  };
  const mutedStyle: React.CSSProperties = {
    color: config.boardMutedTextColor || preset.mutedTextColor,
  };

  const latestAnnouncement = config.announcements[0] ?? null;

  return (
    <section
      aria-label={config.boardName || 'FLICK CHAT OFFICIAL BOARD'}
      data-testid="official-board-banner"
      data-layout={config.layout}
      style={bgStyle}
      className={`w-full rounded-[24px] border overflow-hidden ${className}`}
    >
      {config.layout !== 'compact' && config.boardBannerUrl && (
        <div className="w-full h-28 sm:h-36 overflow-hidden relative bg-black/40">
          <img
            src={config.boardBannerUrl}
            alt={`${config.boardName} banner`}
            loading="lazy"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
        </div>
      )}

      <div
        className={`p-4 sm:p-5 ${
          config.layout === 'split'
            ? 'grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-4 items-center'
            : 'space-y-3.5'
        }`}
      >
        <div className="flex items-start gap-3.5 min-w-0">
          {(config.boardProfileImageUrl || config.boardLogoUrl) ? (
            <img
              src={config.boardProfileImageUrl || config.boardLogoUrl}
              alt={`${config.boardName} logo`}
              loading="lazy"
              className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl object-cover border border-white/25 shrink-0 bg-black/40"
            />
          ) : (
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-black/35 border border-white/25 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" style={{ color: config.boardTextColor }} />
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {config.boardLogoUrl && config.boardProfileImageUrl && (
                <img
                  src={config.boardLogoUrl}
                  alt=""
                  loading="lazy"
                  className="w-5 h-5 rounded-md object-cover shrink-0"
                />
              )}
              <h2 className="font-display text-sm sm:text-base font-bold uppercase tracking-[0.08em] truncate">
                {config.boardName}
              </h2>
              {preview && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border border-current/30 opacity-80">
                  {config.status}
                </span>
              )}
            </div>
            {config.boardDescription && (
              <p className="text-xs sm:text-[13px] leading-relaxed" style={mutedStyle}>
                {config.boardDescription}
              </p>
            )}
          </div>
        </div>

        {latestAnnouncement && (
          <div className="rounded-2xl bg-black/25 border border-white/15 p-3 sm:p-3.5 space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider opacity-85">
              <Megaphone className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{latestAnnouncement.title}</span>
            </div>
            {latestAnnouncement.body && (
              <p className="text-xs leading-relaxed line-clamp-3" style={mutedStyle}>
                {latestAnnouncement.body}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
