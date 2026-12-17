import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BadgeCheck,
  Ban,
  Bell,
  Check,
  Copy,
  Crown,
  Flame,
  Hash,
  History,
  Image as ImageIcon,
  LayoutDashboard,
  Link2,
  Lock,
  LogOut,
  Megaphone,
  Palette,
  Plus,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { isSafeMediaUrl } from '../lib/validation';
import * as api from '../services/flickApi';
import type {
  Conversation,
  Friendship,
  GroupChannelType,
  GroupPermissionKey,
  GroupPermissions,
  GroupRole,
  GroupRoleDef,
  GroupWorkspacePayload,
} from '../types/flick';

export type GroupSettingsSectionId =
  | 'overview'
  | 'personalization'
  | 'roles'
  | 'members'
  | 'invites'
  | 'channels'
  | 'moderation'
  | 'notifications'
  | 'privacy'
  | 'audit'
  | 'danger';

const GROUP_CATEGORIES = [
  'Gaming',
  'Esports',
  'FPS',
  'MOBA',
  'RPG',
  'Battle Royale',
  'Streaming',
  'Community',
] as const;

const ACCENT_SWATCHES = [
  '#DC2626',
  '#FF3333',
  '#FFFFFF',
  '#F59E0B',
  '#10B981',
  '#38BDF8',
  '#A855F7',
];

const ICON_EMOJIS = ['🎮', '🔥', '⚡', '👑', '🛡️', '🎯', '🏆', '👾'];

const PERMISSION_LABELS: Array<{
  key: GroupPermissionKey;
  label: string;
  desc: string;
}> = [
  { key: 'manage_messages', label: 'Manage Messages', desc: 'Moderate threads and resolve reports' },
  { key: 'delete_messages', label: 'Delete Messages', desc: 'Remove messages from any member' },
  { key: 'pin_messages', label: 'Pin Messages', desc: 'Pin or unpin messages in channels' },
  { key: 'manage_members', label: 'Manage Members', desc: 'Approve or reject join requests' },
  { key: 'invite_members', label: 'Invite Members', desc: 'Generate and share group invite links' },
  { key: 'mute_members', label: 'Mute Members', desc: 'Temporarily mute disruptive members' },
  { key: 'kick_members', label: 'Kick Members', desc: 'Remove members from the group' },
  { key: 'ban_members', label: 'Ban Members', desc: 'Ban and unban users permanently' },
  { key: 'manage_channels', label: 'Manage Channels', desc: 'Create, reorder, and lock channels' },
  { key: 'manage_roles', label: 'Manage Roles', desc: 'Create custom roles and edit permissions' },
  { key: 'edit_group_info', label: 'Edit Group Info', desc: 'Change name, description, and artwork' },
  { key: 'manage_group_settings', label: 'Manage Group Settings', desc: 'Change privacy, slowmode, and discovery' },
  { key: 'manage_announcements', label: 'Manage Announcements', desc: 'Post in read-only announcement channels' },
  { key: 'view_audit_log', label: 'View Audit Log', desc: 'Inspect moderation and admin activity' },
];

export interface GroupSettingsModalProps {
  open: boolean;
  onClose: () => void;
  reducedMotion: boolean;
  group: Conversation | null;
  currentUserId: string;
  isPlatformAdmin?: boolean;
  friends: Friendship[];
  onInviteFriend: (groupId: string, friendUserId: string) => Promise<void>;
  onUpdateGroup: (
    groupId: string,
    updates: {
      name: string;
      description: string;
      is_public: boolean;
      voice_room_enabled: boolean;
      announcements_only: boolean;
    }
  ) => Promise<void>;
  onChangeRole: (groupId: string, userId: string, role: GroupRole) => Promise<void>;
  onKickMember: (groupId: string, userId: string) => Promise<void>;
  onLeaveGroup: (groupId: string) => Promise<void>;
  onDeleteGroup?: (groupId: string) => Promise<void>;
  onWorkspaceUpdated?: () => Promise<void>;
}

export const GroupSettingsModal: React.FC<GroupSettingsModalProps> = ({
  open,
  onClose,
  reducedMotion,
  group,
  currentUserId,
  isPlatformAdmin = false,
  friends,
  onInviteFriend,
  onUpdateGroup,
  onChangeRole,
  onKickMember,
  onLeaveGroup,
  onDeleteGroup,
  onWorkspaceUpdated,
}) => {
  const [section, setSection] = useState<GroupSettingsSectionId>('overview');
  const [workspace, setWorkspace] = useState<GroupWorkspacePayload | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Overview & Personalization & Privacy fields
  const [name, setName] = useState(group?.name || '');
  const [description, setDescription] = useState(group?.description || '');
  const [category, setCategory] = useState(group?.category || 'Gaming');
  const [isPublic, setIsPublic] = useState(Boolean(group?.is_public));
  const [discoverable, setDiscoverable] = useState(group?.discoverable ?? true);
  const [requireApproval, setRequireApproval] = useState(Boolean(group?.require_approval));
  const [privacyLevel, setPrivacyLevel] = useState<'open' | 'approval' | 'invite_only'>(
    group?.privacy_level ?? (group?.is_public ? 'open' : 'invite_only')
  );
  const [voiceEnabled, setVoiceEnabled] = useState(group?.voice_room_enabled ?? true);
  const [announcementsOnly, setAnnouncementsOnly] = useState(Boolean(group?.announcements_only));
  const [defaultNotifications, setDefaultNotifications] = useState<'all' | 'mentions' | 'none'>(
    group?.default_notifications ?? 'all'
  );
  const [slowmodeSeconds, setSlowmodeSeconds] = useState<number>(group?.slowmode_seconds ?? 0);
  const [accentColor, setAccentColor] = useState(group?.accent_color || '#DC2626');
  const [iconEmoji, setIconEmoji] = useState(group?.icon_emoji || '');
  const [iconUrl, setIconUrl] = useState<string | null>(group?.icon_url ?? null);
  const [bannerUrl, setBannerUrl] = useState<string | null>(group?.banner_url ?? null);

  // Invites & Join Requests
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [inviteFriendId, setInviteFriendId] = useState('');
  const [inviteHours, setInviteHours] = useState<string>('24');
  const [inviteMaxUses, setInviteMaxUses] = useState<string>('25');

  // Roles
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleColor, setNewRoleColor] = useState('#DC2626');

  // Members
  const [memberSearch, setMemberSearch] = useState('');
  const [banReasonInput, setBanReasonInput] = useState('');

  // Channels
  const [newChName, setNewChName] = useState('');
  const [newChDesc, setNewChDesc] = useState('');
  const [newChType, setNewChType] = useState<GroupChannelType>('text');
  const [newChPrivate, setNewChPrivate] = useState(false);
  const [newChReadonly, setNewChReadonly] = useState(false);

  // Audit Log Filter
  const [auditFilter, setAuditFilter] = useState('');

  // Danger Zone
  const [transferTargetId, setTransferTargetId] = useState('');
  const [deleteConfirmName, setDeleteConfirmName] = useState('');

  const syncFormFromGroup = useCallback((g: Conversation) => {
    setName(g.name || '');
    setDescription(g.description || '');
    setCategory(g.category || 'Gaming');
    setIsPublic(Boolean(g.is_public));
    setDiscoverable(g.discoverable ?? true);
    setRequireApproval(Boolean(g.require_approval));
    setPrivacyLevel(g.privacy_level ?? (g.is_public ? 'open' : 'invite_only'));
    setVoiceEnabled(g.voice_room_enabled ?? true);
    setAnnouncementsOnly(Boolean(g.announcements_only));
    setDefaultNotifications(g.default_notifications ?? 'all');
    setSlowmodeSeconds(g.slowmode_seconds ?? 0);
    setAccentColor(g.accent_color || '#DC2626');
    setIconEmoji(g.icon_emoji || '');
    setIconUrl(g.icon_url ?? null);
    setBannerUrl(g.banner_url ?? null);
  }, []);

  const targetGroupId = group?.id ?? null;

  const loadWorkspace = useCallback(async (groupIdToLoad: string) => {
    setLoadingWorkspace(true);
    try {
      const payload = await api.fetchGroupWorkspace(groupIdToLoad);
      setWorkspace(payload);
      if (payload.group) {
        syncFormFromGroup(payload.group);
      }
      setSelectedRoleId((prev) =>
        prev && payload.roles.some((r) => r.id === prev)
          ? prev
          : (payload.roles[0]?.id ?? null)
      );
    } catch {
      // Allow graceful local-props mode in pre-backend or SSR test environments
    } finally {
      setLoadingWorkspace(false);
    }
  }, [syncFormFromGroup]);

  useEffect(() => {
    if (open && group) {
      setWorkspace((prev) => (prev?.group?.id === group.id ? prev : null));
      syncFormFromGroup(group);
      setBannerError(null);
      setBannerNotice(null);
      setDeleteConfirmName('');
      void loadWorkspace(group.id);
    } else if (!open) {
      setBannerError(null);
      setBannerNotice(null);
    }
    // Intentionally keyed on open + group.id so parent workspace refreshes don't wipe form edits or saved banners
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, targetGroupId]);

  const effectiveGroup = workspace?.group ?? group;
  const members = effectiveGroup?.members ?? [];
  const myMember = members.find((m) => m.user_id === currentUserId);
  const myRole =
    effectiveGroup?.created_by === currentUserId
      ? 'owner'
      : myMember?.role ?? 'member';
  const isOwner = myRole === 'owner';

  const perms: GroupPermissions = workspace?.myPermissions ?? {
    manage_messages: isOwner || myRole === 'admin' || myRole === 'moderator',
    delete_messages: isOwner || myRole === 'admin' || myRole === 'moderator',
    pin_messages: isOwner || myRole === 'admin' || myRole === 'moderator' || myRole === 'staff',
    manage_members: isOwner || myRole === 'admin' || myRole === 'moderator',
    invite_members: isOwner || myRole === 'admin' || myRole === 'moderator' || myRole === 'staff',
    kick_members: isOwner || myRole === 'admin' || myRole === 'moderator',
    ban_members: isOwner || myRole === 'admin',
    manage_channels: isOwner || myRole === 'admin',
    manage_roles: isOwner || myRole === 'admin',
    edit_group_info: isOwner || myRole === 'admin',
    manage_group_settings: isOwner || myRole === 'admin',
    manage_announcements: isOwner || myRole === 'admin' || myRole === 'moderator' || myRole === 'staff',
    view_audit_log: isOwner || myRole === 'admin' || myRole === 'moderator',
    mute_members: isOwner || myRole === 'admin' || myRole === 'moderator',
  };

  const rolesList = workspace?.roles ?? [];
  const selectedRole: GroupRoleDef | null =
    rolesList.find((r) => r.id === selectedRoleId) ?? rolesList[0] ?? null;

  const channelsList = workspace?.channels ?? effectiveGroup?.channels ?? [];
  const invitesList = workspace?.invites ?? [];
  const bansList = workspace?.bans ?? [];
  const joinRequests = workspace?.joinRequests ?? [];
  const pendingJoinRequests = joinRequests.filter((jr) => jr.status === 'pending');
  const reportsList = workspace?.reports ?? [];
  const auditLogs = workspace?.auditLogs ?? [];

  const memberIds = new Set(members.map((m) => m.user_id));
  const invitableFriends = friends.filter(
    (f) => f.status === 'accepted' && f.peer && !memberIds.has(f.peer.id)
  );

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        (m.profile?.display_name || '').toLowerCase().includes(q) ||
        (m.profile?.username || '').toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q)
    );
  }, [members, memberSearch]);

  const mutedMembers = useMemo(
    () =>
      members.filter(
        (m) => m.muted_until && new Date(m.muted_until).getTime() > Date.now()
      ),
    [members]
  );

  const filteredAudits = useMemo(() => {
    const q = auditFilter.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (a) =>
        a.action.toLowerCase().includes(q) ||
        (a.actor?.display_name || '').toLowerCase().includes(q) ||
        a.target_type.toLowerCase().includes(q)
    );
  }, [auditLogs, auditFilter]);

  const notifySaved = async (msg: string) => {
    if (effectiveGroup?.id) {
      await loadWorkspace(effectiveGroup.id);
    }
    await onWorkspaceUpdated?.();
    setBannerError(null);
    setBannerNotice(msg);
  };

  const handlePatchSettings = async (
    payload: Partial<Conversation>,
    successMsg = 'Group settings saved.'
  ) => {
    if (!effectiveGroup) return;
    setSaving(true);
    setBannerError(null);
    setBannerNotice(null);
    try {
      const updated = await api.patchGroupSettings(effectiveGroup.id, payload);
      if (updated) {
        syncFormFromGroup(updated);
        setWorkspace((prev) =>
          prev ? { ...prev, group: { ...prev.group, ...updated } } : prev
        );
      }
      await notifySaved(successMsg);
    } catch (err) {
      setBannerError(api.extractApiErrorMessage(err, 'Unable to update group settings.'));
    } finally {
      setSaving(false);
    }
  };

  const handleUploadAsset = async (kind: 'icon' | 'banner', file: File) => {
    if (!effectiveGroup) return;
    setSaving(true);
    setBannerError(null);
    setBannerNotice(null);
    try {
      const url = await api.uploadPublicAsset('group-assets', currentUserId, file);
      let updated: Conversation | null = null;
      if (kind === 'icon') {
        setIconUrl(url);
        updated = await api.patchGroupSettings(effectiveGroup.id, { icon_url: url });
      } else {
        setBannerUrl(url);
        updated = await api.patchGroupSettings(effectiveGroup.id, { banner_url: url });
      }
      if (updated) {
        syncFormFromGroup(updated);
        setWorkspace((prev) =>
          prev ? { ...prev, group: { ...prev.group, ...updated } } : prev
        );
      }
      await notifySaved(`Group ${kind === 'icon' ? 'logo' : 'banner'} updated.`);
    } catch (err) {
      setBannerError(api.extractApiErrorMessage(err, `Unable to upload group ${kind}.`));
    } finally {
      setSaving(false);
    }
  };

  const copyText = (value: string, key: string) => {
    void navigator.clipboard?.writeText(value);
    setCopiedCode(key);
    window.setTimeout(() => setCopiedCode(null), 1500);
  };

  const navItems: Array<{
    id: GroupSettingsSectionId;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'personalization', label: 'Personalization', icon: <Palette className="w-4 h-4" /> },
    { id: 'roles', label: 'Roles & Perms', icon: <Crown className="w-4 h-4" /> },
    { id: 'members', label: 'Members', icon: <Users className="w-4 h-4" />, badge: members.length },
    {
      id: 'invites',
      label: 'Invites',
      icon: <Link2 className="w-4 h-4" />,
      badge: pendingJoinRequests.length || undefined,
    },
    { id: 'channels', label: 'Channels', icon: <Hash className="w-4 h-4" /> },
    {
      id: 'moderation',
      label: 'Moderation',
      icon: <ShieldAlert className="w-4 h-4" />,
      badge: reportsList.filter((r) => r.status === 'open').length || undefined,
    },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="w-4 h-4" /> },
    { id: 'privacy', label: 'Privacy', icon: <Lock className="w-4 h-4" /> },
    { id: 'audit', label: 'Audit Log', icon: <History className="w-4 h-4" /> },
    { id: 'danger', label: 'Danger Zone', icon: <AlertTriangle className="w-4 h-4" /> },
  ];

  const stats = workspace?.stats ?? {
    totalMembers: members.length,
    onlineMembers: members.filter((m) => m.profile?.status && m.profile.status !== 'offline').length,
    totalMessages: 0,
    messagesLast24h: 0,
    pendingJoinRequests: pendingJoinRequests.length,
    openReportsCount: reportsList.filter((r) => r.status === 'open').length,
    activeInvitesCount: invitesList.filter((i) => !i.is_revoked).length,
    channelCount: channelsList.length,
  };

  return (
    <AnimatePresence>
      {open && effectiveGroup && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.16 }}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }}
            transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-5xl h-[92vh] sm:h-[85vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[#0A0A0C] border border-[#292929] overflow-hidden"
          >
            {/* Modal Header */}
            <header className="px-4 sm:px-6 py-3.5 border-b border-[#292929] bg-black flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar src={iconUrl} name={effectiveGroup.name || 'Group'} size="sm" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h2 className="font-display text-base sm:text-lg font-bold text-white truncate">
                      {effectiveGroup.name || 'Group Settings'}
                    </h2>
                    {effectiveGroup.is_verified && (
                      <BadgeCheck className="w-4 h-4 text-[#FF3333] shrink-0" />
                    )}
                    {effectiveGroup.is_featured && (
                      <Flame className="w-4 h-4 text-[#F59E0B] shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-[#B3B3B3] font-mono-tabular truncate">
                    FLICK CHAT Community Console · Role: {myRole}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close group settings"
                className="min-h-[42px] min-w-[42px] rounded-xl bg-[#111111] border border-[#292929] text-[#B3B3B3] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </header>

            {/* Body: Mobile Horizontal Nav + Desktop Sidebar + Right Content */}
            <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
              {/* Navigation Rail */}
              <nav
                aria-label="Group settings sections"
                className="lg:w-56 shrink-0 border-b lg:border-b-0 lg:border-r border-[#292929] bg-[#070708] p-2 lg:p-3 flex lg:flex-col gap-1 smooth-scroll-x lg:smooth-scroll-y"
              >
                {navItems.map((item) => {
                  const active = section === item.id;
                  const isDanger = item.id === 'danger';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSection(item.id)}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        active
                          ? isDanger
                            ? 'bg-[#FF3333] text-white'
                            : 'bg-[#DC2626] text-white'
                          : isDanger
                          ? 'text-[#FF3333] hover:bg-[#FF3333]/10'
                          : 'text-[#B3B3B3] hover:text-white hover:bg-[#141416]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        {item.icon}
                        <span>{item.label}</span>
                      </span>
                      {item.badge !== undefined && item.badge > 0 && (
                        <span
                          className={`px-1.5 py-0.5 rounded-md font-mono-tabular text-[10px] ${
                            active ? 'bg-black/30 text-white' : 'bg-[#181818] text-white'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              {/* Main Section Content */}
              <div className="flex-1 min-w-0 smooth-scroll-y p-4 sm:p-6 space-y-5">
                {workspace && !workspace.migration009Applied && (
                  <div className="p-3.5 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/50 text-xs text-white space-y-1">
                    <p className="font-semibold text-[#FF3333]">
                      Database Migration 009 Required for Full Community Tables
                    </p>
                    <p className="text-[#B3B3B3]">
                      Apply <code className="text-white">supabase/migrations/009_discord_community_upgrade.sql</code> in Supabase SQL Editor to enable custom roles, multiple channels, expiring invites, bans, and join requests.
                    </p>
                  </div>
                )}

                {bannerError && (
                  <div className="p-3 rounded-xl bg-[#FF3333]/15 border border-[#FF3333]/50 text-xs text-[#FF3333]">
                    {bannerError}
                  </div>
                )}
                {bannerNotice && (
                  <div className="p-3 rounded-xl bg-white/10 border border-white/30 text-xs text-white flex items-center gap-2">
                    <Check className="w-4 h-4 text-white shrink-0" />
                    <span>{bannerNotice}</span>
                  </div>
                )}

                {loadingWorkspace && !workspace && (
                  <div className="space-y-3">
                    <div className="h-20 rounded-2xl fc-skeleton border border-[#292929]" />
                    <div className="h-32 rounded-2xl fc-skeleton border border-[#292929]" />
                  </div>
                )}

                {/* 1. OVERVIEW & DASHBOARD */}
                {section === 'overview' && (
                  <div className="space-y-5">
                    <div>
                      <h3 className="font-display text-base font-bold text-white">
                        Group Dashboard
                      </h3>
                      <p className="text-xs text-[#B3B3B3] mt-0.5">
                        Created {new Date(effectiveGroup.created_at).toLocaleDateString()} · Category: {effectiveGroup.category || 'Gaming'}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="p-3.5 rounded-xl bg-[#111111] border border-[#292929]">
                        <p className="text-[11px] text-[#B3B3B3]">Members Online</p>
                        <p className="mt-1 font-display text-xl font-bold font-mono-tabular text-white">
                          {stats.onlineMembers}
                          <span className="text-xs text-[#777777] font-normal"> / {stats.totalMembers}</span>
                        </p>
                      </div>
                      <div className="p-3.5 rounded-xl bg-[#111111] border border-[#292929]">
                        <p className="text-[11px] text-[#B3B3B3]">Messages (24h)</p>
                        <p className="mt-1 font-display text-xl font-bold font-mono-tabular text-white">
                          {stats.messagesLast24h}
                          <span className="text-xs text-[#777777] font-normal"> / {stats.totalMessages}</span>
                        </p>
                      </div>
                      <div className="p-3.5 rounded-xl bg-[#111111] border border-[#292929]">
                        <p className="text-[11px] text-[#B3B3B3]">Channels</p>
                        <p className="mt-1 font-display text-xl font-bold font-mono-tabular text-white">
                          {stats.channelCount}
                        </p>
                      </div>
                      <div className="p-3.5 rounded-xl bg-[#111111] border border-[#292929]">
                        <p className="text-[11px] text-[#B3B3B3]">Pending Alerts</p>
                        <p className="mt-1 font-display text-xl font-bold font-mono-tabular text-[#FF3333]">
                          {stats.pendingJoinRequests + stats.openReportsCount}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-3 pt-2 border-t border-[#292929]">
                      <div>
                        <label className="block text-xs text-[#B3B3B3] mb-1">Group Name</label>
                        <input
                          type="text"
                          value={name}
                          disabled={!perms.edit_group_info}
                          onChange={(e) => setName(e.target.value)}
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white focus:outline-none focus:border-[#DC2626] disabled:opacity-60"
                        />
                      </div>

                      <div>
                        <label className="block text-xs text-[#B3B3B3] mb-1">Description</label>
                        <textarea
                          rows={3}
                          value={description}
                          disabled={!perms.edit_group_info}
                          onChange={(e) => setDescription(e.target.value)}
                          className="w-full p-3 rounded-xl bg-black border border-[#292929] text-sm text-white focus:outline-none focus:border-[#DC2626] disabled:opacity-60"
                        />
                      </div>

                      <div>
                        <label className="block text-xs text-[#B3B3B3] mb-1">Community Category</label>
                        <select
                          value={category}
                          disabled={!perms.edit_group_info}
                          onChange={(e) => setCategory(e.target.value)}
                          className="w-full min-h-[42px] px-3 rounded-xl bg-black border border-[#292929] text-sm text-white focus:outline-none focus:border-[#DC2626] disabled:opacity-60"
                        >
                          {GROUP_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>

                      {isPlatformAdmin && (
                        <div className="p-3.5 rounded-xl bg-[#111111] border border-[#DC2626]/40 space-y-2">
                          <p className="text-xs font-semibold text-[#FF3333] flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5" /> Platform Admin Verification Controls
                          </p>
                          <div className="flex flex-wrap gap-3">
                            <button
                              type="button"
                              onClick={() =>
                                void handlePatchSettings(
                                  { is_verified: !effectiveGroup.is_verified },
                                  'Verification badge updated.'
                                )
                              }
                              className="min-h-[38px] px-3 rounded-xl bg-black border border-[#292929] text-xs font-semibold text-white cursor-pointer"
                            >
                              {effectiveGroup.is_verified ? 'Remove Verified Badge' : 'Grant Verified Badge'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handlePatchSettings(
                                  { is_featured: !effectiveGroup.is_featured },
                                  'Featured community flag updated.'
                                )
                              }
                              className="min-h-[38px] px-3 rounded-xl bg-black border border-[#292929] text-xs font-semibold text-white cursor-pointer"
                            >
                              {effectiveGroup.is_featured ? 'Unfeature Community' : 'Mark Featured'}
                            </button>
                          </div>
                        </div>
                      )}

                      {!perms.edit_group_info && (
                        <p className="text-[11px] text-[#B3B3B3] bg-[#111111] border border-[#292929] rounded-xl px-3 py-2">
                          Read-only view: only group owners or authorized admins can edit group details.
                        </p>
                      )}

                      {perms.edit_group_info && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={async () => {
                            if (workspace) {
                              await handlePatchSettings({
                                name,
                                description,
                                category,
                              });
                            } else {
                              setSaving(true);
                              setBannerError(null);
                              setBannerNotice(null);
                              try {
                                await onUpdateGroup(effectiveGroup.id, {
                                  name,
                                  description,
                                  is_public: isPublic,
                                  voice_room_enabled: voiceEnabled,
                                  announcements_only: announcementsOnly,
                                });
                                await notifySaved('Group settings saved.');
                              } catch (err) {
                                setBannerError(
                                  api.extractApiErrorMessage(err, 'Unable to update group settings.')
                                );
                              } finally {
                                setSaving(false);
                              }
                            }
                          }}
                          className="min-h-[42px] px-5 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {saving ? 'Saving...' : 'Save Group Settings'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* 2. PERSONALIZATION */}
                {section === 'personalization' && (
                  <div className="space-y-5">
                    <div>
                      <h3 className="font-display text-base font-bold text-white">
                        Personalization & Branding
                      </h3>
                      <p className="text-xs text-[#B3B3B3]">
                        Upload custom group logo, banner artwork, accent color, and icon badge.
                      </p>
                    </div>

                    {isSafeMediaUrl(bannerUrl) && (
                      <div className="h-28 rounded-xl overflow-hidden border border-[#292929]">
                        <img
                          src={bannerUrl!}
                          alt="Group banner"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label
                        className={`p-3.5 rounded-xl bg-[#111111] border border-[#292929] flex items-center gap-3 ${
                          perms.edit_group_info
                            ? 'hover:border-[#DC2626] cursor-pointer'
                            : 'opacity-50 cursor-not-allowed pointer-events-none'
                        }`}
                      >
                        <Upload className="w-4 h-4 text-[#FF3333] shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white">Upload Group Logo</p>
                          <p className="text-[11px] text-[#777777]">PNG, JPG, WEBP up to 10MB</p>
                        </div>
                        <input
                          type="file"
                          accept="image/*"
                          disabled={!perms.edit_group_info}
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleUploadAsset('icon', f);
                            e.target.value = '';
                          }}
                        />
                      </label>

                      <label
                        className={`p-3.5 rounded-xl bg-[#111111] border border-[#292929] flex items-center gap-3 ${
                          perms.edit_group_info
                            ? 'hover:border-[#DC2626] cursor-pointer'
                            : 'opacity-50 cursor-not-allowed pointer-events-none'
                        }`}
                      >
                        <ImageIcon className="w-4 h-4 text-[#FF3333] shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white">Upload Group Banner</p>
                          <p className="text-[11px] text-[#777777]">16:9 recommended cover</p>
                        </div>
                        <input
                          type="file"
                          accept="image/*"
                          disabled={!perms.edit_group_info}
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleUploadAsset('banner', f);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>

                    <div>
                      <p className="text-xs text-[#B3B3B3] mb-2">Accent Color</p>
                      <div className="flex flex-wrap gap-2">
                        {ACCENT_SWATCHES.map((swatch) => (
                          <button
                            key={swatch}
                            type="button"
                            disabled={!perms.edit_group_info}
                            onClick={() => setAccentColor(swatch)}
                            aria-label={`Select accent color ${swatch}`}
                            style={{ backgroundColor: swatch }}
                            className={`w-9 h-9 rounded-xl border-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                              accentColor === swatch ? 'border-white scale-105' : 'border-[#292929]'
                            }`}
                          />
                        ))}
                      </div>
                    </div>

                    <div>
                      <p className="text-xs text-[#B3B3B3] mb-2">Group Icon Emblem</p>
                      <div className="flex flex-wrap gap-2">
                        {ICON_EMOJIS.map((em) => (
                          <button
                            key={em}
                            type="button"
                            disabled={!perms.edit_group_info}
                            onClick={() => setIconEmoji(em)}
                            className={`w-10 h-10 rounded-xl border text-lg flex items-center justify-center cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                              iconEmoji === em
                                ? 'bg-[#DC2626] border-[#DC2626]'
                                : 'bg-[#111111] border-[#292929] hover:border-white/40'
                            }`}
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    </div>

                    {perms.edit_group_info && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void handlePatchSettings(
                            { accent_color: accentColor, icon_emoji: iconEmoji || null },
                            'Personalization updated.'
                          )
                        }
                        className="min-h-[42px] px-5 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-semibold cursor-pointer"
                      >
                        {saving ? 'Saving...' : 'Save Personalization'}
                      </button>
                    )}
                  </div>
                )}

                {/* 3. ROLES & PERMISSIONS */}
                {section === 'roles' && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-display text-base font-bold text-white">
                        Roles & Permissions
                      </h3>
                      <p className="text-xs text-[#B3B3B3]">
                        Configure Owner, Admin, Moderator, Staff, Member, and custom community roles.
                      </p>
                    </div>

                    {perms.manage_roles && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (newRoleName.trim().length < 2) return;
                          setSaving(true);
                          try {
                            const created = await api.createCustomGroupRole(effectiveGroup.id, {
                              name: newRoleName.trim(),
                              color: newRoleColor,
                              permissions: {},
                            });
                            setNewRoleName('');
                            setSelectedRoleId(created.id);
                            await notifySaved(`Created role "${created.name}".`);
                          } catch (err) {
                            setBannerError(api.extractApiErrorMessage(err));
                          } finally {
                            setSaving(false);
                          }
                        }}
                        className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-[#111111] border border-[#292929]"
                      >
                        <input
                          type="text"
                          value={newRoleName}
                          onChange={(e) => setNewRoleName(e.target.value)}
                          placeholder="New custom role name (e.g. Squad Captain)"
                          className="flex-1 min-w-[180px] min-h-[38px] px-3 rounded-lg bg-black border border-[#292929] text-xs text-white focus:outline-none focus:border-[#DC2626]"
                        />
                        <input
                          type="color"
                          value={newRoleColor}
                          onChange={(e) => setNewRoleColor(e.target.value)}
                          aria-label="Custom role color"
                          className="w-10 h-9 rounded-lg bg-black border border-[#292929] cursor-pointer"
                        />
                        <button
                          type="submit"
                          disabled={saving || newRoleName.trim().length < 2}
                          className="min-h-[38px] px-3.5 rounded-lg bg-[#DC2626] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Create Role
                        </button>
                      </form>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="space-y-1.5">
                        {rolesList.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => setSelectedRoleId(r.id)}
                            className={`w-full min-h-[40px] px-3 rounded-xl border flex items-center justify-between text-xs font-semibold cursor-pointer ${
                              selectedRole?.id === r.id
                                ? 'bg-[#181818] border-[#DC2626] text-white'
                                : 'bg-[#111111] border-[#292929] text-[#B3B3B3] hover:text-white'
                            }`}
                          >
                            <span className="flex items-center gap-2 truncate">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: r.color }}
                              />
                              <span className="truncate">{r.name}</span>
                            </span>
                            <span className="text-[10px] text-[#777777]">
                              {r.is_system ? 'System' : 'Custom'}
                            </span>
                          </button>
                        ))}
                      </div>

                      <div className="md:col-span-2 p-3.5 rounded-xl bg-[#111111] border border-[#292929] space-y-3">
                        {selectedRole ? (
                          <>
                            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#292929]">
                              <div className="flex items-center gap-2">
                                <span
                                  className="w-3 h-3 rounded-full"
                                  style={{ backgroundColor: selectedRole.color }}
                                />
                                <span className="font-display text-sm font-bold text-white">
                                  {selectedRole.name} Permissions
                                </span>
                              </div>
                              {!selectedRole.is_system && perms.manage_roles && (
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={async () => {
                                    setSaving(true);
                                    setBannerError(null);
                                    try {
                                      await api.deleteGroupRoleDef(effectiveGroup.id, selectedRole.id);
                                      setSelectedRoleId(null);
                                      await notifySaved('Custom role deleted.');
                                    } catch (err) {
                                      setBannerError(api.extractApiErrorMessage(err));
                                    } finally {
                                      setSaving(false);
                                    }
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-[#FF3333]/10 text-[#FF3333] text-xs cursor-pointer disabled:opacity-45"
                                >
                                  Delete Role
                                </button>
                              )}
                            </div>

                            <div className="space-y-2 max-h-72 smooth-scroll-y pr-1">
                              {PERMISSION_LABELS.map((item) => {
                                const enabled = Boolean(selectedRole.permissions?.[item.key]);
                                const locked =
                                  selectedRole.slug === 'owner' ||
                                  (selectedRole.slug === 'admin' && !isOwner) ||
                                  !perms.manage_roles;
                                return (
                                  <label
                                    key={item.key}
                                    className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-black border border-[#292929] cursor-pointer"
                                  >
                                    <div className="min-w-0">
                                      <p className="text-xs font-semibold text-white">
                                        {item.label}
                                      </p>
                                      <p className="text-[11px] text-[#777777]">{item.desc}</p>
                                    </div>
                                    <input
                                      type="checkbox"
                                      checked={enabled}
                                      disabled={locked}
                                      onChange={async (e) => {
                                        const nextPerms = {
                                          ...selectedRole.permissions,
                                          [item.key]: e.target.checked,
                                        };
                                        try {
                                          await api.updateGroupRoleDef(
                                            effectiveGroup.id,
                                            selectedRole.id,
                                            { permissions: nextPerms }
                                          );
                                          await notifySaved(
                                            `Updated ${item.label} for ${selectedRole.name}.`
                                          );
                                        } catch (err) {
                                          setBannerError(api.extractApiErrorMessage(err));
                                        }
                                      }}
                                      className="w-4 h-4 accent-[#DC2626] shrink-0"
                                    />
                                  </label>
                                );
                              })}
                            </div>
                          </>
                        ) : (
                          <p className="text-xs text-[#777777]">
                            Apply Migration 009 to customize granular group role permissions.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* 4. MEMBERS */}
                {section === 'members' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-base font-bold text-white">
                        Members ({members.length})
                      </h3>
                      <div className="relative w-full sm:w-56">
                        <Search className="w-3.5 h-3.5 text-[#777777] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={memberSearch}
                          onChange={(e) => setMemberSearch(e.target.value)}
                          placeholder="Search members..."
                          className="w-full min-h-[38px] pl-8 pr-3 rounded-xl bg-black border border-[#292929] text-xs text-white focus:outline-none focus:border-[#DC2626]"
                        />
                      </div>
                    </div>

                    {invitableFriends.length > 0 && perms.invite_members && (
                      <div className="p-3 rounded-xl bg-[#111111] border border-[#292929] flex flex-wrap items-center gap-2">
                        <UserPlus className="w-4 h-4 text-[#FF3333] shrink-0" />
                        <select
                          value={inviteFriendId}
                          onChange={(e) => setInviteFriendId(e.target.value)}
                          className="flex-1 min-w-[180px] min-h-[38px] px-3 rounded-lg bg-black border border-[#292929] text-xs text-white"
                        >
                          <option value="">Invite a friend directly...</option>
                          {invitableFriends.map((f) => (
                            <option key={f.peer!.id} value={f.peer!.id}>
                              {f.peer!.display_name}
                              {f.peer!.username ? ` (@${f.peer!.username})` : ''}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={!inviteFriendId || saving}
                          onClick={async () => {
                            if (!inviteFriendId) return;
                            setSaving(true);
                            setBannerError(null);
                            try {
                              await onInviteFriend(effectiveGroup.id, inviteFriendId);
                              setInviteFriendId('');
                              await notifySaved('Friend added to group.');
                            } catch (err) {
                              setBannerError(api.extractApiErrorMessage(err));
                            } finally {
                              setSaving(false);
                            }
                          }}
                          className="min-h-[38px] px-4 rounded-lg bg-[#DC2626] text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
                        >
                          Invite
                        </button>
                      </div>
                    )}

                    <div className="space-y-2">
                      {filteredMembers.map((member) => {
                        const isSelf = member.user_id === currentUserId;
                        const isMemberOwner =
                          member.role === 'owner' || member.user_id === effectiveGroup.created_by;
                        const displayRole = isMemberOwner ? 'owner' : member.role;
                        const isMutedNow =
                          member.muted_until &&
                          new Date(member.muted_until).getTime() > Date.now();
                        const customRoles = rolesList.filter((r) => !r.is_system);

                        return (
                          <div
                            key={member.user_id}
                            className="p-3 rounded-xl bg-[#111111] border border-[#292929] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Avatar
                                src={member.profile?.avatar_url}
                                name={member.profile?.display_name || 'Player'}
                                size="sm"
                                status={member.profile?.status}
                                showStatus
                                decorationId={member.profile?.equipped_decoration_id}
                              />
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-white truncate">
                                  {member.profile?.display_name || 'Player'}
                                </p>
                                <div className="text-[11px] text-[#B3B3B3] flex flex-wrap items-center gap-1.5 capitalize">
                                  {displayRole === 'owner' && (
                                    <Crown className="w-3 h-3 text-[#FF3333]" />
                                  )}
                                  {displayRole === 'admin' && (
                                    <ShieldAlert className="w-3 h-3 text-[#EF4444]" />
                                  )}
                                  {displayRole === 'moderator' && (
                                    <Shield className="w-3 h-3 text-[#F59E0B]" />
                                  )}
                                  <span>{displayRole}</span>
                                  {member.custom_role && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span style={{ color: member.custom_role.color }}>
                                        {member.custom_role.name}
                                      </span>
                                    </>
                                  )}
                                  {isMutedNow && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-[#FF3333]">Muted</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            {!isSelf && !isMemberOwner && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {perms.manage_roles && (
                                  <>
                                    <select
                                      aria-label={`Role for ${member.profile?.display_name}`}
                                      value={member.role}
                                      onChange={async (e) => {
                                        const nextRole = e.target.value as GroupRole;
                                        setSaving(true);
                                        setBannerError(null);
                                        try {
                                          if (workspace) {
                                            await api.patchGroupMember(
                                              effectiveGroup.id,
                                              member.user_id,
                                              { role: nextRole }
                                            );
                                            await notifySaved('Member role updated.');
                                          } else {
                                            await onChangeRole(
                                              effectiveGroup.id,
                                              member.user_id,
                                              nextRole
                                            );
                                            await notifySaved('Member role updated.');
                                          }
                                        } catch (err) {
                                          setBannerError(api.extractApiErrorMessage(err));
                                        } finally {
                                          setSaving(false);
                                        }
                                      }}
                                      className="h-8 px-2 rounded-lg bg-black border border-[#292929] text-xs text-white"
                                    >
                                      <option value="member">Member</option>
                                      <option value="staff">Staff</option>
                                      <option value="moderator">Moderator</option>
                                      {isOwner && <option value="admin">Admin</option>}
                                    </select>

                                    {customRoles.length > 0 && (
                                      <select
                                        aria-label={`Custom role for ${member.profile?.display_name}`}
                                        value={member.custom_role_id || ''}
                                        onChange={async (e) => {
                                          setSaving(true);
                                          setBannerError(null);
                                          try {
                                            await api.patchGroupMember(
                                              effectiveGroup.id,
                                              member.user_id,
                                              { custom_role_id: e.target.value || null }
                                            );
                                            await notifySaved('Custom role updated.');
                                          } catch (err) {
                                            setBannerError(api.extractApiErrorMessage(err));
                                          } finally {
                                            setSaving(false);
                                          }
                                        }}
                                        className="h-8 px-2 rounded-lg bg-black border border-[#292929] text-xs text-white"
                                      >
                                        <option value="">No Custom Role</option>
                                        {customRoles.map((cr) => (
                                          <option key={cr.id} value={cr.id}>
                                            {cr.name}
                                          </option>
                                        ))}
                                      </select>
                                    )}
                                  </>
                                )}

                                {perms.mute_members && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      setSaving(true);
                                      setBannerError(null);
                                      try {
                                        await api.muteGroupMember(
                                          effectiveGroup.id,
                                          member.user_id,
                                          isMutedNow ? 0 : 60,
                                          isMutedNow ? undefined : 'Muted by group staff'
                                        );
                                        await notifySaved(
                                          isMutedNow ? 'Member unmuted.' : 'Member muted for 1 hour.'
                                        );
                                      } catch (err) {
                                        setBannerError(api.extractApiErrorMessage(err));
                                      } finally {
                                        setSaving(false);
                                      }
                                    }}
                                    className="h-8 px-2.5 rounded-lg bg-black border border-[#292929] text-[11px] text-[#B3B3B3] hover:text-white cursor-pointer"
                                  >
                                    {isMutedNow ? 'Unmute' : 'Mute 1h'}
                                  </button>
                                )}

                                {perms.kick_members && (
                                  <button
                                    type="button"
                                    aria-label={`Kick ${member.profile?.display_name}`}
                                    onClick={async () => {
                                      setSaving(true);
                                      setBannerError(null);
                                      try {
                                        if (workspace) {
                                          await api.kickGroupMember(effectiveGroup.id, member.user_id);
                                        } else {
                                          await onKickMember(effectiveGroup.id, member.user_id);
                                        }
                                        await notifySaved('Member removed from group.');
                                      } catch (err) {
                                        setBannerError(api.extractApiErrorMessage(err));
                                      } finally {
                                        setSaving(false);
                                      }
                                    }}
                                    className="h-8 px-2.5 rounded-lg bg-[#FF3333]/10 text-[#FF3333] hover:bg-[#FF3333]/20 text-[11px] font-semibold cursor-pointer"
                                  >
                                    Kick
                                  </button>
                                )}

                                {perms.ban_members && (
                                  <button
                                    type="button"
                                    aria-label={`Ban ${member.profile?.display_name}`}
                                    onClick={async () => {
                                      setSaving(true);
                                      setBannerError(null);
                                      try {
                                        await api.banGroupMember(
                                          effectiveGroup.id,
                                          member.user_id,
                                          banReasonInput.trim() || 'Banned by moderator'
                                        );
                                        setBanReasonInput('');
                                        await notifySaved('Member banned from group.');
                                      } catch (err) {
                                        setBannerError(api.extractApiErrorMessage(err));
                                      } finally {
                                        setSaving(false);
                                      }
                                    }}
                                    className="h-8 px-2.5 rounded-lg bg-[#FF3333] text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                                  >
                                    <Ban className="w-3 h-3" /> Ban
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 5. INVITES & JOIN REQUESTS */}
                {section === 'invites' && (
                  <div className="space-y-5">
                    {effectiveGroup.invite_code && (
                      <div className="p-3.5 rounded-xl bg-[#111111] border border-[#292929] flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-[11px] text-[#777777]">Primary Group Invite Code</p>
                          <p className="font-mono-tabular text-sm font-bold text-white">
                            {effectiveGroup.invite_code}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => copyText(effectiveGroup.invite_code!, 'code')}
                            className="min-h-[36px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-white flex items-center gap-1.5 cursor-pointer"
                          >
                            {copiedCode === 'code' ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            {copiedCode === 'code' ? 'Copied' : 'Copy Code'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              copyText(
                                `${typeof window !== 'undefined' ? window.location.origin : ''}/?invite=${effectiveGroup.invite_code}`,
                                'link'
                              )
                            }
                            className="min-h-[36px] px-3 rounded-xl bg-[#DC2626] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            {copiedCode === 'link' ? 'Link Copied' : 'Copy Link'}
                          </button>
                        </div>
                      </div>
                    )}

                    {perms.invite_members && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setSaving(true);
                          try {
                            await api.createGroupInvite(effectiveGroup.id, {
                              expiresInHours: inviteHours === 'never' ? null : Number(inviteHours),
                              maxUses: inviteMaxUses === 'unlimited' ? null : Number(inviteMaxUses),
                            });
                            await notifySaved('New expiring invite link created.');
                          } catch (err) {
                            setBannerError(api.extractApiErrorMessage(err));
                          } finally {
                            setSaving(false);
                          }
                        }}
                        className="p-3.5 rounded-xl bg-[#111111] border border-[#292929] space-y-3"
                      >
                        <p className="text-xs font-semibold text-white">
                          Create Custom Invite Link
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <select
                            value={inviteHours}
                            onChange={(e) => setInviteHours(e.target.value)}
                            className="min-h-[38px] px-3 rounded-lg bg-black border border-[#292929] text-xs text-white"
                          >
                            <option value="1">Expires in 1 hour</option>
                            <option value="24">Expires in 24 hours</option>
                            <option value="168">Expires in 7 days</option>
                            <option value="never">Never expires</option>
                          </select>
                          <select
                            value={inviteMaxUses}
                            onChange={(e) => setInviteMaxUses(e.target.value)}
                            className="min-h-[38px] px-3 rounded-lg bg-black border border-[#292929] text-xs text-white"
                          >
                            <option value="1">1 use</option>
                            <option value="5">5 uses</option>
                            <option value="25">25 uses</option>
                            <option value="100">100 uses</option>
                            <option value="unlimited">Unlimited uses</option>
                          </select>
                          <button
                            type="submit"
                            disabled={saving}
                            className="min-h-[38px] px-4 rounded-lg bg-[#DC2626] text-white text-xs font-semibold cursor-pointer"
                          >
                            Generate Link
                          </button>
                        </div>
                      </form>
                    )}

                    {invitesList.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-[#B3B3B3]">
                          Generated Invites ({invitesList.length})
                        </p>
                        {invitesList.map((inv) => (
                          <div
                            key={inv.id}
                            className="p-3 rounded-xl bg-[#111111] border border-[#292929] flex flex-wrap items-center justify-between gap-2"
                          >
                            <div>
                              <p className="font-mono-tabular text-xs font-bold text-white">
                                {inv.token} {inv.is_revoked ? '· Revoked' : ''}
                              </p>
                              <p className="text-[11px] font-mono-tabular text-[#777777]">
                                Uses: {inv.uses_count}
                                {inv.max_uses ? ` / ${inv.max_uses}` : ' / ∞'} ·{' '}
                                {inv.expires_at
                                  ? `Expires ${new Date(inv.expires_at).toLocaleString()}`
                                  : 'No expiration'}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {!inv.is_revoked && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => copyText(inv.token, inv.id)}
                                    className="px-2.5 py-1.5 rounded-lg bg-black border border-[#292929] text-xs text-white cursor-pointer"
                                  >
                                    {copiedCode === inv.id ? 'Copied' : 'Copy'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={async () => {
                                      setSaving(true);
                                      setBannerError(null);
                                      try {
                                        await api.revokeGroupInvite(effectiveGroup.id, inv.id);
                                        await notifySaved('Invite revoked.');
                                      } catch (err) {
                                        setBannerError(api.extractApiErrorMessage(err));
                                      } finally {
                                        setSaving(false);
                                      }
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg bg-[#FF3333]/10 text-[#FF3333] text-xs cursor-pointer disabled:opacity-45"
                                  >
                                    Revoke
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {perms.manage_members && (
                      <div className="space-y-2 pt-3 border-t border-[#292929]">
                        <p className="text-xs font-semibold text-white">
                          Pending Join Requests ({pendingJoinRequests.length})
                        </p>
                        {pendingJoinRequests.length === 0 ? (
                          <p className="text-xs text-[#777777]">No pending join requests.</p>
                        ) : (
                          pendingJoinRequests.map((jr) => (
                            <div
                              key={jr.id}
                              className="p-3 rounded-xl bg-[#111111] border border-[#292929] flex flex-wrap items-center justify-between gap-2"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Avatar
                                  src={jr.profile?.avatar_url}
                                  name={jr.profile?.display_name || 'Player'}
                                  size="sm"
                                  decorationId={jr.profile?.equipped_decoration_id}
                                />
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-white truncate">
                                    {jr.profile?.display_name || 'Player'}
                                  </p>
                                  <p className="text-[11px] text-[#B3B3B3] truncate">
                                    {jr.message}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={async () => {
                                    setSaving(true);
                                    setBannerError(null);
                                    try {
                                      await api.reviewGroupJoinRequest(
                                        effectiveGroup.id,
                                        jr.id,
                                        'approved'
                                      );
                                      await notifySaved('Join request approved.');
                                    } catch (err) {
                                      setBannerError(api.extractApiErrorMessage(err));
                                    } finally {
                                      setSaving(false);
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-[#DC2626] text-white text-xs font-semibold cursor-pointer disabled:opacity-45"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={async () => {
                                    setSaving(true);
                                    setBannerError(null);
                                    try {
                                      await api.reviewGroupJoinRequest(
                                        effectiveGroup.id,
                                        jr.id,
                                        'rejected'
                                      );
                                      await notifySaved('Join request rejected.');
                                    } catch (err) {
                                      setBannerError(api.extractApiErrorMessage(err));
                                    } finally {
                                      setSaving(false);
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-black border border-[#292929] text-xs text-[#B3B3B3] cursor-pointer disabled:opacity-45"
                                >
                                  Reject
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* 6. CHANNELS */}
                {section === 'channels' && (
                  <div className="space-y-5">
                    <div>
                      <h3 className="font-display text-base font-bold text-white">
                        Community Channels ({channelsList.length})
                      </h3>
                      <p className="text-xs text-[#B3B3B3]">
                        Create text, announcement, media, voice, or private staff channels.
                      </p>
                    </div>

                    {perms.manage_channels && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!newChName.trim()) return;
                          setSaving(true);
                          try {
                            await api.createGroupChannel(effectiveGroup.id, {
                              name: newChName.trim(),
                              description: newChDesc.trim(),
                              channel_type: newChType,
                              is_private: newChPrivate || newChType === 'staff',
                              is_readonly: newChReadonly || newChType === 'announcement',
                            });
                            setNewChName('');
                            setNewChDesc('');
                            await notifySaved('Channel created.');
                          } catch (err) {
                            setBannerError(api.extractApiErrorMessage(err));
                          } finally {
                            setSaving(false);
                          }
                        }}
                        className="p-3.5 rounded-xl bg-[#111111] border border-[#292929] space-y-3"
                      >
                        <p className="text-xs font-semibold text-white">Create New Channel</p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={newChName}
                            onChange={(e) => setNewChName(e.target.value)}
                            placeholder="Channel name (e.g. scrim-lfg)"
                            className="min-h-[38px] px-3 rounded-lg bg-black border border-[#292929] text-xs text-white focus:outline-none focus:border-[#DC2626]"
                          />
                          <select
                            value={newChType}
                            onChange={(e) => setNewChType(e.target.value as GroupChannelType)}
                            className="min-h-[38px] px-3 rounded-lg bg-black border border-[#292929] text-xs text-white"
                          >
                            <option value="text">Text Channel</option>
                            <option value="announcement">Announcement Channel</option>
                            <option value="media">Media & Clips</option>
                            <option value="staff">Private Staff Room</option>
                            <option value="voice">Voice Channel</option>
                          </select>
                        </div>
                        <input
                          type="text"
                          value={newChDesc}
                          onChange={(e) => setNewChDesc(e.target.value)}
                          placeholder="Short topic or rules description..."
                          className="w-full min-h-[38px] px-3 rounded-lg bg-black border border-[#292929] text-xs text-white"
                        />
                        <div className="flex flex-wrap items-center gap-4 text-xs text-[#B3B3B3]">
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={newChPrivate}
                              onChange={(e) => setNewChPrivate(e.target.checked)}
                              className="accent-[#DC2626]"
                            />
                            Private (Staff/Allowed Roles only)
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={newChReadonly}
                              onChange={(e) => setNewChReadonly(e.target.checked)}
                              className="accent-[#DC2626]"
                            />
                            Read-Only for regular members
                          </label>
                        </div>
                        <button
                          type="submit"
                          disabled={saving || !newChName.trim()}
                          className="min-h-[38px] px-4 rounded-lg bg-[#DC2626] text-white text-xs font-semibold cursor-pointer disabled:opacity-45"
                        >
                          + Create Channel
                        </button>
                      </form>
                    )}

                    <div className="space-y-2">
                      {channelsList.map((ch, idx) => (
                        <div
                          key={ch.id}
                          className="p-3 rounded-xl bg-[#111111] border border-[#292929] flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {ch.channel_type === 'voice' ? (
                              <Volume2 className="w-4 h-4 text-[#FF3333] shrink-0" />
                            ) : ch.channel_type === 'announcement' ? (
                              <Megaphone className="w-4 h-4 text-[#FF3333] shrink-0" />
                            ) : ch.is_private ? (
                              <Lock className="w-4 h-4 text-[#F59E0B] shrink-0" />
                            ) : (
                              <Hash className="w-4 h-4 text-white shrink-0" />
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-white truncate">
                                #{ch.name}
                              </p>
                              <p className="text-[11px] text-[#777777] truncate">
                                {ch.channel_type}
                                {ch.is_private ? ' · Private' : ''}
                                {ch.is_readonly ? ' · Read-only' : ''}
                                {ch.description ? ` · ${ch.description}` : ''}
                              </p>
                            </div>
                          </div>

                          {perms.manage_channels && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0 || saving}
                                aria-label={`Move ${ch.name} up`}
                                onClick={async () => {
                                  const ids = channelsList.map((c) => c.id);
                                  [ids[idx - 1], ids[idx]] = [ids[idx], ids[idx - 1]];
                                  setSaving(true);
                                  setBannerError(null);
                                  try {
                                    await api.reorderGroupChannels(effectiveGroup.id, ids);
                                    await notifySaved('Channels reordered.');
                                  } catch (err) {
                                    setBannerError(api.extractApiErrorMessage(err));
                                  } finally {
                                    setSaving(false);
                                  }
                                }}
                                className="p-1.5 rounded-lg bg-black border border-[#292929] text-[#B3B3B3] hover:text-white disabled:opacity-35 cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === channelsList.length - 1 || saving}
                                aria-label={`Move ${ch.name} down`}
                                onClick={async () => {
                                  const ids = channelsList.map((c) => c.id);
                                  [ids[idx], ids[idx + 1]] = [ids[idx + 1], ids[idx]];
                                  setSaving(true);
                                  setBannerError(null);
                                  try {
                                    await api.reorderGroupChannels(effectiveGroup.id, ids);
                                    await notifySaved('Channels reordered.');
                                  } catch (err) {
                                    setBannerError(api.extractApiErrorMessage(err));
                                  } finally {
                                    setSaving(false);
                                  }
                                }}
                                className="p-1.5 rounded-lg bg-black border border-[#292929] text-[#B3B3B3] hover:text-white disabled:opacity-35 cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              {ch.slug !== 'general' && (
                                <button
                                  type="button"
                                  disabled={saving}
                                  aria-label={`Delete ${ch.name}`}
                                  onClick={async () => {
                                    setSaving(true);
                                    setBannerError(null);
                                    try {
                                      await api.deleteGroupChannel(effectiveGroup.id, ch.id);
                                      await notifySaved(`Deleted #${ch.name}.`);
                                    } catch (err) {
                                      setBannerError(api.extractApiErrorMessage(err));
                                    } finally {
                                      setSaving(false);
                                    }
                                  }}
                                  className="p-1.5 rounded-lg bg-[#FF3333]/10 text-[#FF3333] hover:bg-[#FF3333]/20 cursor-pointer disabled:opacity-45"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 7. MODERATION */}
                {section === 'moderation' && (
                  <div className="space-y-5">
                    <div>
                      <h3 className="font-display text-base font-bold text-white">
                        Moderation & Safety Queue
                      </h3>
                      <p className="text-xs text-[#B3B3B3]">
                        Manage banned accounts, active member mutes, and reported messages.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-white">
                        Banned Users ({bansList.length})
                      </p>
                      {bansList.length === 0 ? (
                        <p className="text-xs text-[#777777]">No banned users in this group.</p>
                      ) : (
                        bansList.map((ban) => (
                          <div
                            key={ban.id}
                            className="p-3 rounded-xl bg-[#111111] border border-[#292929] flex items-center justify-between gap-2"
                          >
                            <div>
                              <p className="text-xs font-semibold text-white">
                                {ban.profile?.display_name || ban.user_id}
                              </p>
                              <p className="text-[11px] text-[#777777]">
                                {ban.reason || 'No reason provided'}
                              </p>
                            </div>
                            {perms.ban_members && (
                              <button
                                type="button"
                                disabled={saving}
                                onClick={async () => {
                                  setSaving(true);
                                  setBannerError(null);
                                  try {
                                    await api.unbanGroupMember(effectiveGroup.id, ban.user_id);
                                    await notifySaved('User unbanned.');
                                  } catch (err) {
                                    setBannerError(api.extractApiErrorMessage(err));
                                  } finally {
                                    setSaving(false);
                                  }
                                }}
                                className="px-3 py-1.5 rounded-lg bg-black border border-[#292929] text-xs text-white cursor-pointer disabled:opacity-45"
                              >
                                Unban
                              </button>
                            )}
                          </div>
                        ))
                      )}
                    </div>

                    <div className="space-y-2 pt-3 border-t border-[#292929]">
                      <p className="text-xs font-semibold text-white">
                        Active Mutes ({mutedMembers.length})
                      </p>
                      {mutedMembers.length === 0 ? (
                        <p className="text-xs text-[#777777]">No members currently muted.</p>
                      ) : (
                        mutedMembers.map((m) => (
                          <div
                            key={m.user_id}
                            className="p-3 rounded-xl bg-[#111111] border border-[#292929] flex items-center justify-between gap-2"
                          >
                            <div>
                              <p className="text-xs font-semibold text-white">
                                {m.profile?.display_name || 'Player'}
                              </p>
                              <p className="text-[11px] text-[#777777]">
                                Until {new Date(m.muted_until!).toLocaleString()}
                              </p>
                            </div>
                            {perms.mute_members && (
                              <button
                                type="button"
                                disabled={saving}
                                onClick={async () => {
                                  setSaving(true);
                                  setBannerError(null);
                                  try {
                                    await api.muteGroupMember(effectiveGroup.id, m.user_id, 0);
                                    await notifySaved('Mute lifted.');
                                  } catch (err) {
                                    setBannerError(api.extractApiErrorMessage(err));
                                  } finally {
                                    setSaving(false);
                                  }
                                }}
                                className="px-3 py-1.5 rounded-lg bg-black border border-[#292929] text-xs text-white cursor-pointer disabled:opacity-45"
                              >
                                Unmute
                              </button>
                            )}
                          </div>
                        ))
                      )}
                    </div>

                    <div className="space-y-2 pt-3 border-t border-[#292929]">
                      <p className="text-xs font-semibold text-white">
                        Reported Messages & Users ({reportsList.length})
                      </p>
                      {reportsList.length === 0 ? (
                        <p className="text-xs text-[#777777]">No reports queued for this group.</p>
                      ) : (
                        reportsList.map((rep) => (
                          <div
                            key={rep.id}
                            className="p-3 rounded-xl bg-[#111111] border border-[#292929] flex flex-wrap items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-white">
                                {rep.reason}
                              </p>
                              <p className="text-[11px] text-[#777777]">
                                Status: {rep.status} · By {rep.reporter?.display_name || 'Member'}
                              </p>
                            </div>
                            {rep.status !== 'resolved' && perms.manage_messages && (
                              <button
                                type="button"
                                disabled={saving}
                                onClick={async () => {
                                  setSaving(true);
                                  setBannerError(null);
                                  try {
                                    await api.resolveGroupReport(
                                      effectiveGroup.id,
                                      rep.id,
                                      'resolved',
                                      'Resolved by group moderation'
                                    );
                                    await notifySaved('Report marked resolved.');
                                  } catch (err) {
                                    setBannerError(api.extractApiErrorMessage(err));
                                  } finally {
                                    setSaving(false);
                                  }
                                }}
                                className="px-3 py-1.5 rounded-lg bg-[#DC2626] text-white text-xs font-semibold cursor-pointer disabled:opacity-45"
                              >
                                Resolve
                              </button>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {/* 8. NOTIFICATIONS */}
                {section === 'notifications' && (
                  <div className="space-y-5">
                    <div>
                      <h3 className="font-display text-base font-bold text-white">
                        Group Notification Settings
                      </h3>
                      <p className="text-xs text-[#B3B3B3]">
                        Configure your personal alert preference and community defaults.
                      </p>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#111111] border border-[#292929] space-y-2">
                      <p className="text-xs font-semibold text-white">
                        My Notification Level in this Group
                      </p>
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            { id: 'all', label: 'All Messages' },
                            { id: 'mentions', label: 'Mentions Only' },
                            { id: 'mute', label: 'Muted' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={saving}
                            onClick={async () => {
                              setSaving(true);
                              setBannerError(null);
                              try {
                                await api.patchGroupMember(effectiveGroup.id, currentUserId, {
                                  notify_level: opt.id,
                                });
                                await notifySaved(`Your notification preference set to ${opt.label}.`);
                              } catch (err) {
                                setBannerError(api.extractApiErrorMessage(err));
                              } finally {
                                setSaving(false);
                              }
                            }}
                            className={`min-h-[40px] px-2 rounded-xl border text-xs font-semibold cursor-pointer disabled:opacity-45 ${
                              (myMember?.notify_level || 'all') === opt.id
                                ? 'bg-[#DC2626] border-[#DC2626] text-white'
                                : 'bg-black border-[#292929] text-[#B3B3B3] hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {perms.manage_group_settings && (
                      <div className="p-3.5 rounded-xl bg-[#111111] border border-[#292929] space-y-3">
                        <p className="text-xs font-semibold text-white">
                          Community Default Notifications
                        </p>
                        <select
                          value={defaultNotifications}
                          onChange={(e) =>
                            setDefaultNotifications(e.target.value as 'all' | 'mentions' | 'none')
                          }
                          className="w-full min-h-[40px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-white"
                        >
                          <option value="all">All Messages</option>
                          <option value="mentions">Mentions & Announcements Only</option>
                          <option value="none">Muted by Default</option>
                        </select>
                        <label className="flex items-center justify-between text-xs text-[#B3B3B3] cursor-pointer">
                          <span>Enable Group Voice Room</span>
                          <input
                            type="checkbox"
                            checked={voiceEnabled}
                            onChange={(e) => setVoiceEnabled(e.target.checked)}
                            className="w-4 h-4 accent-[#DC2626]"
                          />
                        </label>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            void handlePatchSettings({
                              default_notifications: defaultNotifications,
                              voice_room_enabled: voiceEnabled,
                            })
                          }
                          className="min-h-[40px] px-4 rounded-xl bg-[#DC2626] text-white text-xs font-semibold cursor-pointer"
                        >
                          Save Notification Defaults
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* 9. PRIVACY & SECURITY */}
                {section === 'privacy' && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-display text-base font-bold text-white">
                        Privacy, Discovery & Security
                      </h3>
                      <p className="text-xs text-[#B3B3B3]">
                        Control who can discover, request to join, and post in this community.
                      </p>
                    </div>

                    <div className="space-y-3 p-4 rounded-xl bg-[#111111] border border-[#292929] text-xs">
                      <label className={`flex items-center justify-between gap-3 ${perms.manage_group_settings ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}>
                        <div>
                          <p className="font-semibold text-white">Public Community</p>
                          <p className="text-[#777777]">Allow non-members to find and join</p>
                        </div>
                        <input
                          type="checkbox"
                          checked={isPublic}
                          disabled={!perms.manage_group_settings}
                          onChange={(e) => setIsPublic(e.target.checked)}
                          className="w-4 h-4 accent-[#DC2626] disabled:cursor-not-allowed"
                        />
                      </label>

                      <label className={`flex items-center justify-between gap-3 ${perms.manage_group_settings ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}>
                        <div>
                          <p className="font-semibold text-white">Show in Community Discovery</p>
                          <p className="text-[#777777]">Index this community in search & categories</p>
                        </div>
                        <input
                          type="checkbox"
                          checked={discoverable}
                          disabled={!perms.manage_group_settings}
                          onChange={(e) => setDiscoverable(e.target.checked)}
                          className="w-4 h-4 accent-[#DC2626] disabled:cursor-not-allowed"
                        />
                      </label>

                      <label className={`flex items-center justify-between gap-3 ${perms.manage_group_settings ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}>
                        <div>
                          <p className="font-semibold text-white">Require Moderator Approval</p>
                          <p className="text-[#777777]">New applicants wait in the Join Request queue</p>
                        </div>
                        <input
                          type="checkbox"
                          checked={requireApproval}
                          disabled={!perms.manage_group_settings}
                          onChange={(e) => {
                            setRequireApproval(e.target.checked);
                            if (e.target.checked) setPrivacyLevel('approval');
                          }}
                          className="w-4 h-4 accent-[#DC2626] disabled:cursor-not-allowed"
                        />
                      </label>

                      <label className={`flex items-center justify-between gap-3 ${perms.manage_group_settings ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}>
                        <div>
                          <p className="font-semibold text-white">Announcements-Only Mode</p>
                          <p className="text-[#777777]">Only Owner, Admin, Moderator & Staff can post</p>
                        </div>
                        <input
                          type="checkbox"
                          checked={announcementsOnly}
                          disabled={!perms.manage_group_settings}
                          onChange={(e) => setAnnouncementsOnly(e.target.checked)}
                          className="w-4 h-4 accent-[#DC2626] disabled:cursor-not-allowed"
                        />
                      </label>

                      <div className="pt-2 border-t border-[#292929] grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[#B3B3B3] mb-1">Access Mode</label>
                          <select
                            value={privacyLevel}
                            disabled={!perms.manage_group_settings}
                            onChange={(e) =>
                              setPrivacyLevel(e.target.value as 'open' | 'approval' | 'invite_only')
                            }
                            className="w-full min-h-[38px] px-3 rounded-lg bg-black border border-[#292929] text-white disabled:opacity-55 disabled:cursor-not-allowed"
                          >
                            <option value="open">Open Public</option>
                            <option value="approval">Approval Required</option>
                            <option value="invite_only">Invite-Only Private</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[#B3B3B3] mb-1">Slowmode Cooldown</label>
                          <select
                            value={slowmodeSeconds}
                            disabled={!perms.manage_group_settings}
                            onChange={(e) => setSlowmodeSeconds(Number(e.target.value))}
                            className="w-full min-h-[38px] px-3 rounded-lg bg-black border border-[#292929] text-white disabled:opacity-55 disabled:cursor-not-allowed"
                          >
                            <option value={0}>Off</option>
                            <option value={5}>5 seconds</option>
                            <option value={15}>15 seconds</option>
                            <option value={30}>30 seconds</option>
                            <option value={60}>1 minute</option>
                            <option value={300}>5 minutes</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    {!perms.manage_group_settings && (
                      <p className="text-[11px] text-[#B3B3B3] bg-[#111111] border border-[#292929] rounded-xl px-3 py-2">
                        Read-only view: only group owners or authorized admins can modify privacy and security settings.
                      </p>
                    )}

                    {perms.manage_group_settings && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void handlePatchSettings({
                            is_public: isPublic,
                            discoverable,
                            require_approval: requireApproval,
                            privacy_level: privacyLevel,
                            announcements_only: announcementsOnly,
                            slowmode_seconds: slowmodeSeconds,
                          })
                        }
                        className="min-h-[42px] px-5 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {saving ? 'Saving...' : 'Save Privacy & Security'}
                      </button>
                    )}
                  </div>
                )}

                {/* 10. AUDIT LOG */}
                {section === 'audit' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-base font-bold text-white">
                        Audit Log
                      </h3>
                      <input
                        type="text"
                        value={auditFilter}
                        onChange={(e) => setAuditFilter(e.target.value)}
                        placeholder="Filter action or actor..."
                        className="min-h-[36px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-white focus:outline-none focus:border-[#DC2626]"
                      />
                    </div>

                    {!perms.view_audit_log ? (
                      <p className="text-xs text-[#777777]">
                        You do not have permission to view this group&apos;s audit log.
                      </p>
                    ) : filteredAudits.length === 0 ? (
                      <p className="text-xs text-[#777777]">No audit log entries yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {filteredAudits.map((log) => (
                          <div
                            key={log.id}
                            className="p-3 rounded-xl bg-[#111111] border border-[#292929] flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-white truncate">
                                {log.actor?.display_name || 'Member'} ·{' '}
                                <span className="text-[#FF3333]">
                                  {log.action.replace(/_/g, ' ')}
                                </span>
                              </p>
                              <p className="text-[11px] text-[#777777] truncate">
                                Target: {log.target_type}
                              </p>
                            </div>
                            <span className="text-[11px] font-mono-tabular text-[#777777] shrink-0">
                              {new Date(log.created_at).toLocaleString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 11. DANGER ZONE */}
                {section === 'danger' && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-display text-base font-bold text-[#FF3333]">
                        Danger Zone
                      </h3>
                      <p className="text-xs text-[#B3B3B3]">
                        Leave the community, transfer ownership, or permanently delete the group.
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-[#111111] border border-[#292929] space-y-2">
                      <p className="text-xs font-semibold text-white">Leave Group</p>
                      <p className="text-[11px] text-[#777777]">
                        {isOwner
                          ? 'You are the owner. Transfer ownership below or delete the group to leave.'
                          : 'You will no longer receive messages from this group.'}
                      </p>
                      <button
                        type="button"
                        disabled={isOwner || saving}
                        onClick={async () => {
                          setSaving(true);
                          setBannerError(null);
                          try {
                            await onLeaveGroup(effectiveGroup.id);
                            onClose();
                          } catch (err) {
                            setBannerError(api.extractApiErrorMessage(err));
                          } finally {
                            setSaving(false);
                          }
                        }}
                        className="min-h-[40px] px-4 rounded-xl bg-black border border-[#FF3333]/50 text-[#FF3333] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Leave Group
                      </button>
                    </div>

                    {isOwner && (
                      <>
                        <div className="p-4 rounded-xl bg-[#111111] border border-[#292929] space-y-3">
                          <p className="text-xs font-semibold text-white">Transfer Ownership</p>
                          <div className="flex flex-wrap gap-2">
                            <select
                              value={transferTargetId}
                              onChange={(e) => setTransferTargetId(e.target.value)}
                              className="flex-1 min-w-[180px] min-h-[40px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-white"
                            >
                              <option value="">Select new owner...</option>
                              {members
                                .filter((m) => m.user_id !== currentUserId)
                                .map((m) => (
                                  <option key={m.user_id} value={m.user_id}>
                                    {m.profile?.display_name || m.user_id} ({m.role})
                                  </option>
                                ))}
                            </select>
                            <button
                              type="button"
                              disabled={!transferTargetId || saving}
                              onClick={async () => {
                                if (!transferTargetId) return;
                                setSaving(true);
                                try {
                                  await api.transferGroupOwnership(
                                    effectiveGroup.id,
                                    transferTargetId
                                  );
                                  setTransferTargetId('');
                                  await notifySaved('Ownership transferred.');
                                } catch (err) {
                                  setBannerError(api.extractApiErrorMessage(err));
                                } finally {
                                  setSaving(false);
                                }
                              }}
                              className="min-h-[40px] px-4 rounded-xl bg-[#F59E0B] text-black text-xs font-bold cursor-pointer disabled:opacity-45"
                            >
                              Transfer Ownership
                            </button>
                          </div>
                        </div>

                        <div className="p-4 rounded-xl bg-[#FF3333]/10 border border-[#FF3333]/50 space-y-3">
                          <p className="text-xs font-bold text-[#FF3333]">
                            Delete Group Permanently
                          </p>
                          <p className="text-[11px] text-[#B3B3B3]">
                            Type{' '}
                            <span className="font-mono-tabular text-white font-semibold">
                              {effectiveGroup.name}
                            </span>{' '}
                            to confirm permanent deletion of all channels and messages.
                          </p>
                          <div className="flex flex-wrap gap-2">
                            <input
                              type="text"
                              value={deleteConfirmName}
                              onChange={(e) => setDeleteConfirmName(e.target.value)}
                              placeholder={effectiveGroup.name || 'Group name'}
                              className="flex-1 min-w-[180px] min-h-[40px] px-3 rounded-xl bg-black border border-[#FF3333]/40 text-xs text-white focus:outline-none focus:border-[#FF3333]"
                            />
                            <button
                              type="button"
                              disabled={
                                saving ||
                                deleteConfirmName.trim() !== (effectiveGroup.name || '').trim()
                              }
                              onClick={async () => {
                                setSaving(true);
                                try {
                                  await api.deleteGroupCommunity(
                                    effectiveGroup.id,
                                    deleteConfirmName.trim()
                                  );
                                  await onDeleteGroup?.(effectiveGroup.id);
                                  onClose();
                                } catch (err) {
                                  setBannerError(api.extractApiErrorMessage(err));
                                } finally {
                                  setSaving(false);
                                }
                              }}
                              className="min-h-[40px] px-4 rounded-xl bg-[#FF3333] text-white text-xs font-bold cursor-pointer disabled:opacity-40"
                            >
                              Delete Group
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
