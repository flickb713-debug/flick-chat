import React from 'react';
import { BadgeCheck, Crown, Shield, ShieldCheck, Star } from 'lucide-react';
import { formatRoleDisplayName, isEveryoneRole } from '../lib/rolePermissions';
import type { GroupRole, GroupRoleDef } from '../types/flick';

export function getRoleFallbackColor(roleSlug: string): string {
  switch (roleSlug.toLowerCase()) {
    case 'owner':
      return '#FFFFFF';
    case 'admin':
      return '#E4E4E7';
    case 'moderator':
      return '#A1A1AA';
    case 'staff':
      return '#71717A';
    default:
      return '#52525B';
  }
}

export function renderRoleIcon(
  slug: string,
  emoji?: string | null,
  className = 'w-3 h-3',
  iconUrl?: string | null
) {
  const imageSrc = iconUrl && iconUrl.trim() ? iconUrl.trim() : emoji && /^https?:\/\//i.test(emoji.trim()) ? emoji.trim() : null;
  if (imageSrc) {
    return (
      <img
        src={imageSrc}
        alt=""
        referrerPolicy="no-referrer"
        className={`${className} rounded-[4px] object-cover shrink-0`}
      />
    );
  }
  if (emoji && emoji.trim()) {
    return (
      <span aria-hidden="true" className="text-[11px] leading-none shrink-0">
        {emoji.trim()}
      </span>
    );
  }
  switch (slug.toLowerCase()) {
    case 'owner':
      return <Crown className={`${className} shrink-0`} />;
    case 'admin':
      return <ShieldCheck className={`${className} shrink-0`} />;
    case 'moderator':
      return <Shield className={`${className} shrink-0`} />;
    case 'staff':
      return <Star className={`${className} shrink-0`} />;
    default:
      return null;
  }
}

interface RoleBadgeProps {
  role?: GroupRoleDef | null;
  fallbackRole?: GroupRole;
  showHierarchy?: boolean;
  compact?: boolean;
}

export const RoleBadge: React.FC<RoleBadgeProps> = ({
  role,
  fallbackRole,
  showHierarchy = false,
  compact = false,
}) => {
  if (!role && (!fallbackRole || fallbackRole === 'member')) return null;
  if (role && isEveryoneRole(role)) return null;

  const slug = (role?.slug || fallbackRole || 'member').toLowerCase();
  const label = role
    ? formatRoleDisplayName(role)
    : slug.charAt(0).toUpperCase() + slug.slice(1);
  const color = role?.color || getRoleFallbackColor(slug);
  const icon = renderRoleIcon(
    slug,
    role?.icon_emoji,
    compact ? 'w-3 h-3' : 'w-3.5 h-3.5',
    role?.icon_url ?? null
  );

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg border border-white/12 light:border-zinc-200 bg-white/[0.06] light:bg-zinc-100 text-white light:text-zinc-900 font-medium whitespace-nowrap shrink-0 ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-xs'
      }`}
    >
      <span
        aria-hidden="true"
        className="w-2 h-2 rounded-full shrink-0 border border-black/25 light:border-zinc-300"
        style={{ backgroundColor: color }}
      />
      {icon}
      <span className="truncate max-w-[140px]">{label}</span>
      {showHierarchy && typeof role?.position === 'number' && (
        <span className="text-zinc-400 light:text-zinc-500 font-mono-tabular text-[10px]">
          #{role.position}
        </span>
      )}
    </span>
  );
};

export const VerifiedMemberBadge: React.FC<{ title?: string; className?: string }> = ({
  title = 'Verified Member',
  className = 'w-4 h-4',
}) => (
  <BadgeCheck
    aria-label={title}
    className={`${className} text-white light:text-zinc-900 shrink-0`}
  />
);

export const StaffTeamBadge: React.FC<{
  isStaff?: boolean | null;
  label?: string | null;
  compact?: boolean;
  className?: string;
}> = ({ isStaff, label, compact = false, className = '' }) => {
  if (isStaff !== true) return null;
  const badgeText =
    typeof label === 'string' && label.trim() ? label.trim().toUpperCase() : 'STAFF TEAM';
  return (
    <span
      title="Verified FLICK CHAT Staff Team"
      data-verified-staff="true"
      className={`inline-flex items-center gap-1 rounded-[6px] bg-[#16A34A] border border-[#22C55E]/80 text-white font-bold uppercase tracking-wider whitespace-nowrap shrink-0 shadow-xs ${
        compact ? 'px-1.5 py-[2px] text-[9px] leading-none' : 'px-2 py-0.5 text-[10px] leading-tight'
      } ${className}`}
    >
      <ShieldCheck className={compact ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0'} />
      <span>{badgeText}</span>
    </span>
  );
};

