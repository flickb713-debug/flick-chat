import React, { useState } from 'react';
import { Crown, Flame, Shield, Star, Zap } from 'lucide-react';
import { MediaAssetRenderer } from './MediaAssetRenderer';

export type ServerIconPresetKey = 'shield' | 'crown' | 'zap' | 'flame' | 'star';

const PRESET_MAP: Record<ServerIconPresetKey, React.ComponentType<{ className?: string }>> = {
  shield: Shield,
  crown: Crown,
  zap: Zap,
  flame: Flame,
  star: Star,
};

export interface ServerIconProps {
  serverId?: string | null;
  serverName?: string | null;
  customIconUrl?: string | null;
  presetIconKey?: string | null;
  className?: string;
  iconClassName?: string;
  color?: string;
  style?: React.CSSProperties;
  eager?: boolean;
  onCustomError?: () => void;
}

/**
 * Single authoritative reusable ServerIcon renderer used across:
 * server headers, server lists, group overview, profile server badges,
 * server tag previews, and server tags.
 *
 * Rules:
 * - Strictly prefers `customIconUrl` when valid — NEVER replaces a valid custom icon with a preset.
 * - Preserves PNG/WebP transparency & aspect ratio via `MediaAssetRenderer` (`object-contain`).
 * - Logs structured diagnostics on broken custom URLs instead of silently failing.
 */
export const ServerIcon: React.FC<ServerIconProps> = ({
  serverId,
  serverName,
  customIconUrl,
  presetIconKey,
  className = 'w-4 h-4 rounded-[4px] inline-flex items-center justify-center shrink-0',
  iconClassName = 'w-3 h-3',
  color,
  style,
  eager = true,
  onCustomError,
}) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const cleanUrl = (customIconUrl ?? '').trim();
  const isValidCustom = Boolean(cleanUrl && /^(https?:\/\/|data:image\/)/i.test(cleanUrl));
  const canRenderCustom = isValidCustom && failedUrl !== cleanUrl;

  if (canRenderCustom) {
    return (
      <span
        style={style}
        className={className}
        data-server-id={serverId || undefined}
      >
        <MediaAssetRenderer
          src={cleanUrl}
          alt={serverName ? `${serverName} icon` : 'Server icon'}
          kind="server_icon"
          eager={eager}
          className="w-full h-full inline-flex items-center justify-center"
          imgClassName="w-full h-full object-contain select-none"
          onError={() => {
            console.warn('[FLICK MediaDiag] ServerIcon custom image failed to load', {
              serverId: serverId || 'unknown',
              serverName: serverName || 'unknown',
              src: cleanUrl.slice(0, 140),
            });
            setFailedUrl(cleanUrl);
            onCustomError?.();
          }}
        />
      </span>
    );
  }

  // Only render a predefined icon when NO custom URL is configured and presetIconKey was explicitly chosen
  if (!isValidCustom && presetIconKey) {
    const key = presetIconKey.trim().toLowerCase() as ServerIconPresetKey;
    const PresetComp = PRESET_MAP[key];
    if (PresetComp) {
      return (
        <span
          data-server-icon-preset={key}
          data-server-id={serverId || undefined}
          className={className}
          style={{ ...(style || {}), ...(color ? { color } : {}) }}
        >
          <PresetComp className={iconClassName} />
        </span>
      );
    }
  }

  return null;
};
