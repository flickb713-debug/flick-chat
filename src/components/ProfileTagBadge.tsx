import React from 'react';
import {
  Award,
  BadgeCheck,
  Compass,
  Crown,
  Flame,
  Gamepad2,
  Gem,
  Heart,
  Megaphone,
  Music,
  Shield,
  ShieldCheck,
  Sparkles,
  Star,
  Sword,
  Terminal,
  Video,
  Zap,
} from 'lucide-react';
import { resolveProfileDisplayTag } from '../lib/displayTags';
import type { DisplayTag, Profile } from '../types/flick';

export const TagIconGlyph: React.FC<{
  iconKey?: string | null;
  className?: string;
}> = ({ iconKey, className = 'w-3 h-3' }) => {
  switch ((iconKey || '').toLowerCase()) {
    case 'shield-check':
      return <ShieldCheck className={`${className} shrink-0`} />;
    case 'shield':
      return <Shield className={`${className} shrink-0`} />;
    case 'crown':
      return <Crown className={`${className} shrink-0`} />;
    case 'star':
      return <Star className={`${className} shrink-0`} />;
    case 'sparkles':
      return <Sparkles className={`${className} shrink-0`} />;
    case 'badge-check':
      return <BadgeCheck className={`${className} shrink-0`} />;
    case 'video':
      return <Video className={`${className} shrink-0`} />;
    case 'flame':
      return <Flame className={`${className} shrink-0`} />;
    case 'zap':
      return <Zap className={`${className} shrink-0`} />;
    case 'award':
      return <Award className={`${className} shrink-0`} />;
    case 'gem':
      return <Gem className={`${className} shrink-0`} />;
    case 'heart':
      return <Heart className={`${className} shrink-0`} />;
    case 'sword':
      return <Sword className={`${className} shrink-0`} />;
    case 'terminal':
      return <Terminal className={`${className} shrink-0`} />;
    case 'music':
      return <Music className={`${className} shrink-0`} />;
    case 'gamepad-2':
      return <Gamepad2 className={`${className} shrink-0`} />;
    case 'megaphone':
      return <Megaphone className={`${className} shrink-0`} />;
    case 'compass':
      return <Compass className={`${className} shrink-0`} />;
    default:
      return null;
  }
};

export interface ProfileTagBadgeProps {
  profile?: Partial<Profile> | null;
  tag?: DisplayTag | null;
  compact?: boolean;
  skipIfStaffShown?: boolean;
  className?: string;
}

export const ProfileTagBadge: React.FC<ProfileTagBadgeProps> = ({
  profile,
  tag: explicitTag,
  compact = false,
  skipIfStaffShown = true,
  className = '',
}) => {
  const resolved = explicitTag ?? resolveProfileDisplayTag(profile);
  if (!resolved || resolved.type === 'none') return null;

  // Avoid rendering duplicate Staff Team badge right next to <StaffTeamBadge />
  if (skipIfStaffShown && profile?.is_staff === true && resolved.type === 'staff_team') {
    return null;
  }

  return (
    <span
      data-display-tag={resolved.type}
      title={`Display Tag: ${resolved.label}`}
      style={{
        backgroundColor: resolved.bgColor,
        color: resolved.textColor,
      }}
      className={`inline-flex items-center gap-1 rounded-[6px] border border-white/15 font-bold uppercase tracking-wider whitespace-nowrap shrink-0 shadow-xs ${
        compact ? 'px-1.5 py-[2px] text-[9px] leading-none' : 'px-2 py-0.5 text-[10px] leading-tight'
      } ${className}`}
    >
      {resolved.showIcon && resolved.iconKey && (
        <TagIconGlyph
          iconKey={resolved.iconKey}
          className={compact ? 'w-2.5 h-2.5' : 'w-3 h-3'}
        />
      )}
      <span className="truncate max-w-[140px]">{resolved.label}</span>
    </span>
  );
};
