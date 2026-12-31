import React from 'react';
import { Crown, Flame, Shield, Star, Zap } from 'lucide-react';
import {
  computeServerTagDimensionStyles,
  getReadableTextColor,
  isValidHexColor,
  normalizeHexColor,
  sanitizeServerTagSizeConfig,
  type ServerTagSizeConfig,
} from '../lib/displayTags';
import { MediaAssetRenderer } from './MediaAssetRenderer';
import { ServerIcon } from './ServerIcon';

export type ServerTagIconKey = 'shield' | 'crown' | 'zap' | 'flame' | 'star';

export const SERVER_TAG_PRESET_ICONS: Array<{
  key: ServerTagIconKey;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'shield', label: 'Shield', Icon: Shield },
  { key: 'crown', label: 'Crown', Icon: Crown },
  { key: 'zap', label: 'Bolt', Icon: Zap },
  { key: 'flame', label: 'Flame', Icon: Flame },
  { key: 'star', label: 'Star', Icon: Star },
];

export function findServerTagPresetIcon(iconKey?: string | null) {
  if (!iconKey) return null;
  return SERVER_TAG_PRESET_ICONS.find((i) => i.key === iconKey.toLowerCase()) ?? null;
}

export function renderServerTagPresetIcon(
  iconKey?: string | null,
  className = 'w-3 h-3'
): React.ReactNode {
  const entry = findServerTagPresetIcon(iconKey);
  if (!entry) return null;
  const IconComp = entry.Icon;
  return <IconComp className={className} />;
}

export type ServerTagBadgeSize = 'compact' | 'md' | 'lg';

interface ServerTagBadgeProps {
  label?: string | null;
  serverId?: string | null;
  serverName?: string | null;
  iconKey?: string | null;
  iconUrl?: string | null;
  bgColor?: string | null;
  textColor?: string | null;
  size?: ServerTagBadgeSize;
  sizeConfig?: ServerTagSizeConfig | null;
  badgePack?: string | null;
  className?: string;
}

const SIZE_CLASSES: Record<
  ServerTagBadgeSize,
  { container: string; iconWrap: string; iconGlyph: string; text: string }
> = {
  compact: {
    container: 'gap-1.5 px-2 py-0.5 rounded-md text-[10px]',
    iconWrap: 'w-4 h-4 rounded-[4px]',
    iconGlyph: 'w-3 h-3',
    text: 'max-w-[96px]',
  },
  md: {
    container: 'gap-1.5 px-2.5 py-1 rounded-lg text-[11px] sm:text-xs',
    iconWrap: 'w-5 h-5 rounded-[5px]',
    iconGlyph: 'w-3.5 h-3.5',
    text: 'max-w-[120px]',
  },
  lg: {
    container: 'gap-2 px-3 py-1.5 rounded-xl text-xs sm:text-sm',
    iconWrap: 'w-7 h-7 rounded-md',
    iconGlyph: 'w-4 h-4',
    text: 'max-w-[148px]',
  },
};

/**
 * Rounded [Server Icon] ServerTag badge used in
 * group lists, server headers, overview modals, user profiles, and Edit Profile -> Server Badges.
 * Strictly renders the exact custom iconUrl when configured, or the exact selected
 * predefined iconKey via <ServerIcon /> — never substitutes a random/different server's icon.
 * Supports custom HEX background color with automatic high-contrast readable text
 * and optional clamped ServerTagSizeConfig.
 */
export const ServerTagBadge: React.FC<ServerTagBadgeProps> = ({
  label,
  serverId = null,
  serverName = null,
  iconKey = null,
  iconUrl = null,
  bgColor = null,
  textColor = null,
  size = 'md',
  sizeConfig = null,
  badgePack = null,
  className = '',
}) => {
  const text = (label ?? '').trim();
  if (!text) return null;

  const hasCustomBg = Boolean(bgColor && isValidHexColor(bgColor));
  const resolvedBg = hasCustomBg ? normalizeHexColor(bgColor) : null;
  const resolvedText = resolvedBg
    ? textColor && isValidHexColor(textColor)
      ? normalizeHexColor(textColor)
      : getReadableTextColor(resolvedBg)
    : null;

  const safeSizeConfig = sanitizeServerTagSizeConfig(sizeConfig);
  const customDims = safeSizeConfig ? computeServerTagDimensionStyles(safeSizeConfig) : null;

  const packRimStyle: React.CSSProperties =
    badgePack === 'apex_monolith'
      ? { boxShadow: '0 0 0 1px rgba(255,255,255,0.65), 0 0 14px rgba(255,255,255,0.2)' }
      : badgePack === 'sovereign_crest'
      ? { boxShadow: '0 0 0 1px rgba(228,228,231,0.5), 0 0 10px rgba(255,255,255,0.12)' }
      : badgePack === 'volt_pulse'
      ? { boxShadow: '0 0 0 1px rgba(196,181,253,0.45)' }
      : {};

  const colorStyle: React.CSSProperties = resolvedBg
    ? {
        backgroundColor: resolvedBg,
        color: resolvedText ?? getReadableTextColor(resolvedBg),
        borderColor: resolvedText === '#0B0B0B' ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.22)',
      }
    : {};

  const mergedStyle: React.CSSProperties | undefined =
    resolvedBg || customDims || badgePack
      ? {
          ...packRimStyle,
          ...colorStyle,
          ...(customDims ? customDims.containerStyle : {}),
        }
      : undefined;

  const sz = SIZE_CLASSES[size];

  return (
    <span
      style={mergedStyle}
      data-server-tag-bg={resolvedBg || undefined}
      data-server-badge-size={size}
      data-server-badge-pack={badgePack || undefined}
      data-server-tag-preset={customDims ? customDims.config.preset : undefined}
      className={`inline-flex items-center justify-center border font-bold tracking-wide leading-none shrink-0 align-middle overflow-hidden max-w-full ${
        customDims ? '' : sz.container
      } ${
        resolvedBg ? '' : 'bg-[#16161A] border-white/20 text-white'
      } ${className}`}
    >
      <ServerIcon
        serverId={serverId}
        serverName={serverName || text}
        customIconUrl={iconUrl}
        presetIconKey={iconKey}
        color={resolvedText ?? undefined}
        style={customDims ? customDims.iconWrapStyle : undefined}
        className={`${
          customDims ? '' : sz.iconWrap
        } inline-flex items-center justify-center shrink-0 overflow-hidden`}
        iconClassName={customDims ? 'w-[74%] h-[74%]' : sz.iconGlyph}
      />
      <span className={`truncate min-w-0 ${customDims ? 'max-w-full' : sz.text}`}>{text}</span>
    </span>
  );
};

interface ServerEmojiImgProps {
  src?: string | null;
  name: string;
  className?: string;
}

/**
 * Resilient, WebView-safe server emoji renderer backed by MediaAssetRenderer.
 */
export const ServerEmojiImg: React.FC<ServerEmojiImgProps> = ({
  src,
  name,
  className = 'w-8 h-8',
}) => {
  return (
    <MediaAssetRenderer
      src={src}
      alt={`:${name}:`}
      kind="emoji"
      fallbackLabel={`:${name.slice(0, 3)}:`}
      className={`inline-flex shrink-0 ${className}`}
    />
  );
};
