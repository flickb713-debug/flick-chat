import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  BadgeCheck,
  Bell,
  CalendarPlus,
  Check,
  CheckCheck,
  ChevronRight,
  Code2,
  Copy,
  Edit3,
  EyeOff,
  FolderPlus,
  Hash,
  Settings,
  ShieldAlert,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import type { CommunityEvent, Conversation, GroupPermissions } from '../types/flick';
import { ServerIcon } from './ServerIcon';
import { ServerTagBadge } from './ServerTagBadge';

export function CommunityOverviewModal({
  group,
  myPermissions,
  isOwner,
  onlineCount,
  totalMembers,
  developerMode,
  hideMutedChannels,
  onClose,
  onBoost,
  onInvite,
  onNotifications,
  onOpenSettings,
  onMarkAsRead,
  onCreateChannel,
  onCreateCategory,
  onCreateEvent,
  onEditProfile,
  onToggleHideMuted,
  onUpdatePrivacyToggle,
  onReportCommunity,
  onOpenSecurity,
}: {
  group: Conversation;
  myPermissions: GroupPermissions | null;
  isOwner: boolean;
  onlineCount: number;
  totalMembers: number;
  developerMode: boolean;
  hideMutedChannels: boolean;
  events?: CommunityEvent[];
  onClose: () => void;
  onBoost: () => Promise<void> | void;
  onInvite: () => void;
  onNotifications: () => void;
  onOpenSettings: (section?: string) => void;
  onOpenEvents?: () => void;
  onMarkAsRead: () => void;
  onCreateChannel: () => void;
  onCreateCategory: () => void;
  onCreateEvent: () => void;
  onEditProfile: () => void;
  onToggleHideMuted: (next: boolean) => void;
  onUpdatePrivacyToggle: (
    key: 'allow_direct_messages' | 'allow_message_requests' | 'filter_unknown_members',
    next: boolean
  ) => Promise<void> | void;
  onReportCommunity: () => void;
  onOpenSecurity: () => void;
}) {
  const [copiedId, setCopiedId] = useState(false);
  const [boosting, setBoosting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [dragY, setDragY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const canManageChannels =
    isOwner || Boolean(myPermissions?.manage_channels || myPermissions?.create_channels);
  const canManageCategories =
    isOwner || Boolean(myPermissions?.manage_categories || myPermissions?.manage_channels);
  const canManageEvents =
    isOwner || Boolean(myPermissions?.manage_events || myPermissions?.manage_community);
  const canEditProfile =
    isOwner ||
    Boolean(
      myPermissions?.edit_group_info ||
        myPermissions?.manage_banner ||
        myPermissions?.manage_logo ||
        myPermissions?.manage_community
    );
  const canManageSecurity =
    isOwner || Boolean(myPermissions?.manage_security || myPermissions?.manage_group_settings);
  const canManagePrivacy =
    isOwner || Boolean(myPermissions?.manage_group_settings || myPermissions?.manage_community);
  const canOpenSettings =
    isOwner ||
    canManageChannels ||
    canManageCategories ||
    canEditProfile ||
    canManageSecurity ||
    canManagePrivacy ||
    Boolean(
      myPermissions?.manage_roles ||
        myPermissions?.manage_members ||
        myPermissions?.manage_automod ||
        myPermissions?.view_audit_log
    );

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(group.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      setFeedback('Unable to copy Server ID.');
    }
  };

  const handleBoostClick = async () => {
    setBoosting(true);
    setFeedback(null);
    try {
      await onBoost();
      setFeedback('Community boosted.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to boost right now.');
    } finally {
      setBoosting(false);
    }
  };

  const handleMarkReadClick = () => {
    onMarkAsRead();
    setFeedback('All channels marked as read.');
    setTimeout(() => setFeedback(null), 1800);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragStartYRef.current = e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const delta = Math.max(0, e.clientY - dragStartYRef.current);
    setDragY(delta);
  };

  const handlePointerEnd = () => {
    if (dragStartYRef.current === null) return;
    if (dragY > 110) {
      onClose();
    } else {
      setDragY(0);
    }
    dragStartYRef.current = null;
  };

  const renderToggleRow = (
    label: string,
    description: string,
    value: boolean,
    disabled: boolean,
    onChange: (next: boolean) => void
  ) => (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      disabled={disabled}
      onClick={() => onChange(!value)}
      className="w-full px-4 py-3.5 flex items-center justify-between gap-4 text-left active:bg-white/[0.06] hover:bg-white/[0.03] disabled:opacity-50 transition-colors cursor-pointer"
    >
      <div className="min-w-0">
        <div className="text-[15px] font-medium text-white leading-snug">{label}</div>
        <div className="text-xs text-[#A0A0A0] mt-0.5 leading-snug">{description}</div>
      </div>
      <span
        aria-hidden="true"
        className={`w-12 h-7 rounded-full p-0.5 shrink-0 transition-colors duration-200 flex items-center ${
          value ? 'bg-white justify-end' : 'bg-[#1E1E1E] justify-start'
        }`}
      >
        <span
          className={`w-6 h-6 rounded-full transition-colors duration-200 ${
            value ? 'bg-[#000000]' : 'bg-neutral-400'
          }`}
        />
      </span>
    </button>
  );

  const quickActions: Array<{
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
    visible: boolean;
  }> = [
    {
      label: boosting ? 'Opening...' : 'Boost',
      icon: Sparkles,
      onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        void handleBoostClick();
      },
      visible: true,
    },
    {
      label: 'Invite',
      icon: UserPlus,
      onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        onInvite();
      },
      visible: true,
    },
    {
      label: 'Notifications',
      icon: Bell,
      onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        onNotifications();
      },
      visible: true,
    },
    {
      label: 'Settings',
      icon: Settings,
      onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        onOpenSettings('menu');
      },
      visible: canOpenSettings,
    },
  ].filter((a) => a.visible);

  const showCreateCard = canManageChannels || canManageCategories || canManageEvents || canEditProfile;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${group.name || 'Community'} Profile`}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-end justify-center"
      onClick={onClose}
    >
      <motion.div
        initial={{ y: '100%' }}
        animate={{ y: dragY }}
        transition={{ type: 'spring', damping: 32, stiffness: 320 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90vh] bg-[#000000] rounded-t-[30px] flex flex-col overflow-hidden"
      >
        {/* Draggable Handle */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          className="pt-3 pb-2 flex items-center justify-center shrink-0 cursor-grab active:cursor-grabbing touch-none"
        >
          <div className="w-11 h-1.5 rounded-full bg-white/25" />
        </div>

        {/* Scrollable Sheet Content */}
        <div className="flex-1 overflow-y-auto px-4 pb-8 space-y-3.5">
          {/* Header: Rounded-Square Logo, Name, Member & Online Count */}
          <div className="flex items-start justify-between gap-3 pt-1">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-16 h-16 rounded-[20px] bg-[#1E1E1E] flex items-center justify-center overflow-hidden shrink-0 text-2xl font-bold text-white p-1.5">
                {group.icon_url ? (
                  <ServerIcon
                    serverId={group.id}
                    serverName={group.name || 'Community'}
                    customIconUrl={group.icon_url}
                    className="w-full h-full flex items-center justify-center"
                  />
                ) : (
                  <span>{group.icon_emoji || (group.name || 'G').slice(0, 1).toUpperCase()}</span>
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <h2 className="text-xl font-bold text-white truncate">
                    {group.name || 'Community'}
                  </h2>
                  {group.is_verified && (
                    <BadgeCheck className="w-4 h-4 text-white shrink-0" aria-label="Verified" />
                  )}
                  {group.server_tag && (
                    <ServerTagBadge
                      label={group.server_tag}
                      iconKey={group.server_tag_icon_key}
                      iconUrl={group.server_tag_icon_url}
                      bgColor={group.server_tag_bg_color}
                      textColor={group.server_tag_text_color}
                      sizeConfig={group.server_tag_size_config}
                    />
                  )}
                </div>
                <div className="flex items-center gap-2.5 text-xs text-[#A0A0A0] mt-1 tabular-nums">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-white" />
                    {onlineCount} Online
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-neutral-500" />
                    {totalMembers} {totalMembers === 1 ? 'Member' : 'Members'}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close community profile"
              className="w-9 h-9 rounded-full bg-[#1E1E1E] text-neutral-300 hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Four Action Icons */}
          <div
            className={`grid gap-2 pt-1 ${
              quickActions.length === 4 ? 'grid-cols-4' : 'grid-cols-3'
            }`}
          >
            {quickActions.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.label}
                  type="button"
                  onClick={action.onClick}
                  className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-[18px] bg-[#151515] border border-white/[0.09] hover:bg-[#1E1E1E] hover:border-white/25 active:scale-[0.97] transition cursor-pointer"
                >
                  <span className="w-10 h-10 rounded-full bg-white/[0.08] flex items-center justify-center text-white">
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="text-[11px] font-medium text-neutral-200 whitespace-nowrap">
                    {action.label}
                  </span>
                </button>
              );
            })}
          </div>

          {feedback && (
            <div className="rounded-[18px] bg-white/10 px-4 py-2.5 text-xs font-medium text-white text-center">
              {feedback}
            </div>
          )}

          {/* Mark As Read */}
          <section className="rounded-[20px] bg-[#151515] border border-white/[0.09] overflow-hidden">
            <button
              type="button"
              onClick={handleMarkReadClick}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-[15px] font-medium text-white active:bg-white/[0.06] hover:bg-white/[0.03] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3.5">
                <CheckCheck className="w-5 h-5 text-neutral-300" />
                Mark As Read
              </span>
              <ChevronRight className="w-4 h-4 text-neutral-500" />
            </button>
          </section>

          {/* Create & Edit Actions (Permission-Controlled) */}
          {showCreateCard && (
            <section className="rounded-[20px] bg-[#151515] border border-white/[0.09] divide-y divide-white/[0.06] overflow-hidden">
              {canManageChannels && (
                <button
                  type="button"
                  onClick={onCreateChannel}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-[15px] font-medium text-white active:bg-white/[0.06] hover:bg-white/[0.03] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <Hash className="w-5 h-5 text-neutral-300" />
                    Create Channel
                  </span>
                  <ChevronRight className="w-4 h-4 text-neutral-500" />
                </button>
              )}
              {canManageCategories && (
                <button
                  type="button"
                  onClick={onCreateCategory}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-[15px] font-medium text-white active:bg-white/[0.06] hover:bg-white/[0.03] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <FolderPlus className="w-5 h-5 text-neutral-300" />
                    Create Category
                  </span>
                  <ChevronRight className="w-4 h-4 text-neutral-500" />
                </button>
              )}
              {canManageEvents && (
                <button
                  type="button"
                  onClick={onCreateEvent}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-[15px] font-medium text-white active:bg-white/[0.06] hover:bg-white/[0.03] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <CalendarPlus className="w-5 h-5 text-neutral-300" />
                    Create Event
                  </span>
                  <ChevronRight className="w-4 h-4 text-neutral-500" />
                </button>
              )}
              {canEditProfile && (
                <button
                  type="button"
                  onClick={onEditProfile}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-[15px] font-medium text-white active:bg-white/[0.06] hover:bg-white/[0.03] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <Edit3 className="w-5 h-5 text-neutral-300" />
                    Edit Per-server Profile
                  </span>
                  <ChevronRight className="w-4 h-4 text-neutral-500" />
                </button>
              )}
            </section>
          )}

          {/* Toggles */}
          <section className="rounded-[20px] bg-[#151515] border border-white/[0.09] divide-y divide-white/[0.06] overflow-hidden">
            {renderToggleRow(
              'Hide Muted Channels',
              'Collapse channels muted from the sidebar.',
              hideMutedChannels,
              false,
              onToggleHideMuted
            )}
            {renderToggleRow(
              'Allow Direct Messages',
              'Let members send direct messages in this server.',
              group.allow_direct_messages ?? true,
              !canManagePrivacy,
              (next) => onUpdatePrivacyToggle('allow_direct_messages', next)
            )}
            {renderToggleRow(
              'Allow Message Requests',
              'Receive message requests from non-friends.',
              group.allow_message_requests ?? true,
              !canManagePrivacy,
              (next) => onUpdatePrivacyToggle('allow_message_requests', next)
            )}
          </section>

          {/* Safety: Report Raid & Security Actions */}
          <section className="rounded-[20px] bg-[#151515] border border-white/[0.09] divide-y divide-white/[0.06] overflow-hidden">
            <button
              type="button"
              onClick={onReportCommunity}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-[15px] font-medium text-neutral-200 active:bg-white/[0.06] hover:bg-white/[0.03] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3.5">
                <ShieldAlert className="w-5 h-5 text-[#A0A0A0]" />
                Report Raid
              </span>
              <ChevronRight className="w-4 h-4 text-neutral-500" />
            </button>
            {canManageSecurity && (
              <button
                type="button"
                onClick={onOpenSecurity}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-[15px] font-medium text-white active:bg-white/[0.06] hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-3.5">
                  <ShieldAlert className="w-5 h-5 text-neutral-300" />
                  Security Actions
                </span>
                <ChevronRight className="w-4 h-4 text-neutral-500" />
              </button>
            )}
          </section>

          {/* Developer Mode & Server ID (when enabled) */}
          {developerMode && (
            <section className="rounded-[20px] bg-[#151515] border border-white/[0.09] p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] uppercase tracking-wider font-semibold text-[#A0A0A0] flex items-center gap-1.5">
                  <Code2 className="w-3.5 h-3.5" />
                  Developer Mode · Server ID
                </div>
                <div className="text-xs font-mono text-white truncate mt-1">{group.id}</div>
              </div>
              <button
                type="button"
                onClick={handleCopyId}
                className="h-9 px-3.5 rounded-full bg-white text-black text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer hover:bg-neutral-200 transition-colors"
              >
                {copiedId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedId ? 'Copied' : 'Copy Server ID'}
              </button>
            </section>
          )}

          {!canOpenSettings && (
            <div className="text-[11px] text-neutral-500 flex items-center justify-center gap-1.5 pt-1">
              <EyeOff className="w-3.5 h-3.5" />
              Member view — Server Settings require elevated permissions.
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
