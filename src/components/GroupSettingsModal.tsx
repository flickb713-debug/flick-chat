import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BadgeCheck,
  Ban,
  Bell,
  BookOpen,
  Bot,
  Check,
  ChevronRight,
  Compass,
  Copy,
  Crown,
  Edit3,
  Flame,
  GripVertical,
  Hash,
  History,
  Image as ImageIcon,
  Layers,
  Link2,
  Lock,
  LogOut,
  Megaphone,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smile,
  Sparkles,
  Sticker,
  Tag,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { RoleCreationWizard } from './RoleCreationWizard';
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
  | 'menu'
  | 'overview'
  | 'personalization'
  | 'customization'
  | 'integrations'
  | 'server_tag'
  | 'server_template'
  | 'emoji'
  | 'stickers'
  | 'roles'
  | 'members'
  | 'invites'
  | 'channels'
  | 'moderation'
  | 'automod'
  | 'bans'
  | 'security'
  | 'community'
  | 'community_rules'
  | 'welcome_screen'
  | 'discovery'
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
  'TikTok',
  'Friends',
  'Private',
  'Public',
  'Custom',
] as const;

const ACCENT_SWATCHES = [
  '#FFFFFF',
  '#E5E5E5',
  '#A3A3A3',
  '#737373',
  '#525252',
  '#262626',
  '#111111',
];

const ICON_EMOJIS = ['🎮', '🔥', '⚡', '👑', '🛡️', '🎯', '🏆', '🎬'];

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
  { key: 'manage_channels', label: 'Manage Channels', desc: 'Edit, reorder, and lock channels' },
  { key: 'create_channels', label: 'Create Channels', desc: 'Create new text, media, or voice channels' },
  { key: 'delete_channels', label: 'Delete Channels', desc: 'Remove non-default channels' },
  { key: 'manage_categories', label: 'Manage Categories', desc: 'Create, rename, delete, and reorder categories' },
  { key: 'manage_roles', label: 'Manage Roles', desc: 'Create custom roles and edit permissions' },
  { key: 'edit_group_info', label: 'Edit Group Info', desc: 'Change name, description, and metadata' },
  { key: 'manage_community', label: 'Manage Community', desc: 'Manage template, rules, and discovery' },
  { key: 'manage_banner', label: 'Manage Banner', desc: 'Upload or replace community banner' },
  { key: 'manage_logo', label: 'Manage Logo', desc: 'Upload or replace community logo' },
  { key: 'manage_invites', label: 'Manage Invites', desc: 'Create and revoke invite links' },
  { key: 'manage_events', label: 'Manage Events', desc: 'Create, edit, and cancel community events' },
  { key: 'manage_voice_rooms', label: 'Manage Voice Rooms', desc: 'Configure community voice channels' },
  { key: 'manage_automod', label: 'Manage AutoMod', desc: 'Configure blocked words and spam filters' },
  { key: 'manage_security', label: 'Manage Security', desc: 'Configure verification and join protection' },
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
  developerMode?: boolean;
  initialSection?: GroupSettingsSectionId;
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
  onOpenPermissions?: (targetType: 'category' | 'channel', targetId: string) => void;
}

export const GroupSettingsModal: React.FC<GroupSettingsModalProps> = ({
  open,
  onClose,
  reducedMotion,
  group,
  currentUserId,
  isPlatformAdmin = false,
  developerMode = false,
  initialSection = 'overview',
  friends,
  onInviteFriend,
  onUpdateGroup,
  onChangeRole,
  onKickMember,
  onLeaveGroup,
  onDeleteGroup,
  onWorkspaceUpdated,
  onOpenPermissions,
}) => {
  const [section, setSection] = useState<GroupSettingsSectionId>(
    initialSection === 'menu' ? 'overview' : initialSection
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(initialSection === 'menu');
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
  const [accentColor, setAccentColor] = useState(group?.accent_color || '#FFFFFF');
  const [iconEmoji, setIconEmoji] = useState(group?.icon_emoji || '');
  const [iconUrl, setIconUrl] = useState<string | null>(group?.icon_url ?? null);
  const [bannerUrl, setBannerUrl] = useState<string | null>(group?.banner_url ?? null);
  const [serverTag, setServerTag] = useState(group?.server_tag || '');
  const [serverTemplate, setServerTemplate] = useState(group?.server_template || 'gaming');
  const [themePreset, setThemePreset] = useState(group?.theme_preset || 'monochrome');
  const [welcomeMessage, setWelcomeMessage] = useState(group?.welcome_message || '');
  const [memberRules, setMemberRules] = useState(group?.member_rules || '');

  // AutoMod & Security fields
  const [automodEnabled, setAutomodEnabled] = useState(Boolean(group?.automod_enabled));
  const [automodAntiSpam, setAutomodAntiSpam] = useState(group?.automod_anti_spam ?? true);
  const [automodBlockedWordsInput, setAutomodBlockedWordsInput] = useState(
    (group?.automod_blocked_words ?? []).join(', ')
  );
  const [securityVerification, setSecurityVerification] = useState<'none' | 'low' | 'medium' | 'high'>(
    group?.security_verification_level ?? 'low'
  );
  const [securityJoinProtection, setSecurityJoinProtection] = useState(
    Boolean(group?.security_join_protection)
  );
  const [securitySuspiciousAlerts, setSecuritySuspiciousAlerts] = useState(
    group?.security_suspicious_alerts ?? true
  );

  // Customization Expressions
  const [newExprKind, setNewExprKind] = useState<'emoji' | 'sticker' | 'icon'>('emoji');
  const [newExprName, setNewExprName] = useState('');
  const [newExprUrl, setNewExprUrl] = useState('');

  // Invites & Join Requests
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [inviteFriendId, setInviteFriendId] = useState('');
  const [inviteHours, setInviteHours] = useState<string>('24');
  const [inviteMaxUses, setInviteMaxUses] = useState<string>('25');

  // Overview: Inactive, System Messages & Boost Progress
  const [inactiveChannelId, setInactiveChannelId] = useState<string>(group?.inactive_channel_id || '');
  const [inactiveTimeoutSeconds, setInactiveTimeoutSeconds] = useState<number>(
    group?.inactive_timeout_seconds ?? 300
  );
  const [systemChannelId, setSystemChannelId] = useState<string>(group?.system_channel_id || '');
  const [systemWelcomeMessages, setSystemWelcomeMessages] = useState<boolean>(
    group?.system_welcome_messages ?? true
  );
  const [systemWelcomeStickers, setSystemWelcomeStickers] = useState<boolean>(
    group?.system_welcome_stickers ?? true
  );
  const [systemBoostMessages, setSystemBoostMessages] = useState<boolean>(
    group?.system_boost_messages ?? true
  );
  const [systemSetupTips, setSystemSetupTips] = useState<boolean>(
    group?.system_setup_tips ?? true
  );
  const [showBoostProgressBar, setShowBoostProgressBar] = useState<boolean>(
    group?.show_boost_progress_bar ?? true
  );

  // Roles
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleIcon, setNewRoleIcon] = useState('');
  const [newRoleColor, setNewRoleColor] = useState('#FFFFFF');
  const [roleWizardOpen, setRoleWizardOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);

  // Members
  const [memberSearch, setMemberSearch] = useState('');
  const [banReasonInput, setBanReasonInput] = useState('');

  // Channels & Categories
  const [newCatName, setNewCatName] = useState('');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [draggingCatId, setDraggingCatId] = useState<string | null>(null);
  const [dragOverCatId, setDragOverCatId] = useState<string | null>(null);

  const [newChName, setNewChName] = useState('');
  const [newChDesc, setNewChDesc] = useState('');
  const [newChType, setNewChType] = useState<GroupChannelType>('text');
  const [newChCategoryId, setNewChCategoryId] = useState<string>('');
  const [newChPrivate, setNewChPrivate] = useState(false);
  const [newChReadonly, setNewChReadonly] = useState(false);
  const [newChSlowmode, setNewChSlowmode] = useState(0);
  const [newChAllowedRoles, setNewChAllowedRoles] = useState<string[]>([
    'owner',
    'admin',
    'moderator',
    'staff',
    'member',
  ]);

  const [editingChId, setEditingChId] = useState<string | null>(null);
  const [editingChName, setEditingChName] = useState('');
  const [editingChDesc, setEditingChDesc] = useState('');
  const [editingChType, setEditingChType] = useState<GroupChannelType>('text');
  const [editingChCategoryId, setEditingChCategoryId] = useState<string>('');
  const [editingChPrivate, setEditingChPrivate] = useState(false);
  const [editingChReadonly, setEditingChReadonly] = useState(false);
  const [editingChSlowmode, setEditingChSlowmode] = useState(0);
  const [editingChAllowedRoles, setEditingChAllowedRoles] = useState<string[]>([]);
  const [draggingChId, setDraggingChId] = useState<string | null>(null);
  const [dragOverChId, setDragOverChId] = useState<string | null>(null);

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
    setAccentColor(g.accent_color || '#FFFFFF');
    setIconEmoji(g.icon_emoji || '');
    setIconUrl(g.icon_url ?? null);
    setBannerUrl(g.banner_url ?? null);
    setServerTag(g.server_tag || '');
    setServerTemplate(g.server_template || 'gaming');
    setThemePreset(g.theme_preset || 'monochrome');
    setWelcomeMessage(g.welcome_message || '');
    setMemberRules(g.member_rules || '');
    setAutomodEnabled(Boolean(g.automod_enabled));
    setAutomodAntiSpam(g.automod_anti_spam ?? true);
    setAutomodBlockedWordsInput((g.automod_blocked_words ?? []).join(', '));
    setSecurityVerification(g.security_verification_level ?? 'low');
    setSecurityJoinProtection(Boolean(g.security_join_protection));
    setSecuritySuspiciousAlerts(g.security_suspicious_alerts ?? true);
    setInactiveChannelId(g.inactive_channel_id || '');
    setInactiveTimeoutSeconds(g.inactive_timeout_seconds ?? 300);
    setSystemChannelId(g.system_channel_id || '');
    setSystemWelcomeMessages(g.system_welcome_messages ?? true);
    setSystemWelcomeStickers(g.system_welcome_stickers ?? true);
    setSystemBoostMessages(g.system_boost_messages ?? true);
    setSystemSetupTips(g.system_setup_tips ?? true);
    setShowBoostProgressBar(g.show_boost_progress_bar ?? true);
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
      if (initialSection === 'menu') {
        setMobileMenuOpen(true);
        setSection('overview');
      } else {
        setMobileMenuOpen(false);
        setSection(initialSection || 'overview');
      }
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, targetGroupId, initialSection]);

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
    manage_community: isOwner || myRole === 'admin',
    manage_banner: isOwner || myRole === 'admin',
    manage_logo: isOwner || myRole === 'admin',
    create_channels: isOwner || myRole === 'admin',
    delete_channels: isOwner || myRole === 'admin',
    manage_categories: isOwner || myRole === 'admin',
    manage_invites: isOwner || myRole === 'admin' || myRole === 'moderator' || myRole === 'staff',
    manage_events: isOwner || myRole === 'admin' || myRole === 'moderator' || myRole === 'staff',
    manage_voice_rooms: isOwner || myRole === 'admin' || myRole === 'moderator',
    manage_automod: isOwner || myRole === 'admin' || myRole === 'moderator',
    manage_security: isOwner || myRole === 'admin',
  };

  const rolesList = workspace?.roles ?? [];
  const selectedRole: GroupRoleDef | null =
    rolesList.find((r) => r.id === selectedRoleId) ?? rolesList[0] ?? null;

  const categoriesList = workspace?.categories ?? effectiveGroup?.categories ?? [];
  const channelsList = workspace?.channels ?? effectiveGroup?.channels ?? [];
  const expressionsList = workspace?.expressions ?? [];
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

  const isModOrAbove =
    isOwner || myRole === 'admin' || myRole === 'moderator';
  const canEditCommunity =
    isOwner || perms.manage_community || perms.edit_group_info || perms.manage_group_settings;
  const canManageAutoMod = isOwner || perms.manage_automod || perms.manage_group_settings;
  const canManageSecurityPerm = isOwner || perms.manage_security || perms.manage_group_settings;
  const canManageRolesPerm = isOwner || perms.manage_roles;
  const canViewAuditPerm = isOwner || perms.view_audit_log || isModOrAbove;
  const canManageBansPerm = isOwner || perms.ban_members || isModOrAbove;

  const settingsGroups: Array<{
    title: string;
    items: Array<{
      id: GroupSettingsSectionId;
      label: string;
      icon: React.ReactNode;
      badge?: number;
      visible: boolean;
    }>;
  }> = [
    {
      title: 'SETTINGS',
      items: [
        { id: 'overview', label: 'Overview', icon: <Settings className="w-5 h-5" />, visible: true },
        {
          id: 'channels',
          label: 'Channels',
          icon: <Hash className="w-5 h-5" />,
          badge: channelsList.length || undefined,
          visible: isOwner || perms.manage_channels || perms.create_channels || perms.manage_categories || isModOrAbove,
        },
        {
          id: 'integrations',
          label: 'Integrations',
          icon: <Bot className="w-5 h-5" />,
          visible: isOwner || perms.manage_group_settings || perms.manage_community,
        },
        {
          id: 'server_tag',
          label: 'Server Tag',
          icon: <Tag className="w-5 h-5" />,
          visible: canEditCommunity,
        },
        {
          id: 'server_template',
          label: 'Server Template',
          icon: <Layers className="w-5 h-5" />,
          visible: canEditCommunity,
        },
      ],
    },
    {
      title: 'EXPRESSION',
      items: [
        {
          id: 'emoji',
          label: 'Emoji',
          icon: <Smile className="w-5 h-5" />,
          badge: expressionsList.filter((e) => e.kind === 'emoji').length || undefined,
          visible: isOwner || perms.manage_community || perms.edit_group_info || isModOrAbove,
        },
        {
          id: 'stickers',
          label: 'Stickers',
          icon: <Sticker className="w-5 h-5" />,
          badge: expressionsList.filter((e) => e.kind === 'sticker').length || undefined,
          visible: isOwner || perms.manage_community || perms.edit_group_info || isModOrAbove,
        },
      ],
    },
    {
      title: 'PEOPLE',
      items: [
        {
          id: 'members',
          label: 'Members',
          icon: <Users className="w-5 h-5" />,
          badge: members.length,
          visible: true,
        },
        {
          id: 'roles',
          label: 'Roles',
          icon: <Crown className="w-5 h-5" />,
          visible: canManageRolesPerm,
        },
        {
          id: 'invites',
          label: 'Invites',
          icon: <Link2 className="w-5 h-5" />,
          badge: pendingJoinRequests.length || undefined,
          visible: isOwner || perms.invite_members || perms.manage_invites || isModOrAbove,
        },
      ],
    },
    {
      title: 'MODERATION',
      items: [
        {
          id: 'moderation',
          label: 'Moderation',
          icon: <ShieldAlert className="w-5 h-5" />,
          badge: reportsList.filter((r) => r.status === 'open').length || undefined,
          visible: isOwner || perms.manage_messages || isModOrAbove,
        },
        {
          id: 'automod',
          label: 'AutoMod',
          icon: <ShieldCheck className="w-5 h-5" />,
          visible: canManageAutoMod,
        },
        {
          id: 'audit',
          label: 'Audit Log',
          icon: <History className="w-5 h-5" />,
          visible: canViewAuditPerm,
        },
        {
          id: 'bans',
          label: 'Bans',
          icon: <Ban className="w-5 h-5" />,
          badge: bansList.length || undefined,
          visible: canManageBansPerm,
        },
        {
          id: 'security',
          label: 'Security',
          icon: <Shield className="w-5 h-5" />,
          visible: canManageSecurityPerm,
        },
      ],
    },
    {
      title: 'COMMUNITY',
      items: [
        {
          id: 'community',
          label: 'Enable Community',
          icon: <BadgeCheck className="w-5 h-5" />,
          visible: canEditCommunity,
        },
        {
          id: 'community_rules',
          label: 'Community Rules',
          icon: <BookOpen className="w-5 h-5" />,
          visible: canEditCommunity,
        },
        {
          id: 'welcome_screen',
          label: 'Welcome Screen',
          icon: <Sparkles className="w-5 h-5" />,
          visible: canEditCommunity,
        },
        {
          id: 'discovery',
          label: 'Discovery',
          icon: <Compass className="w-5 h-5" />,
          visible: canEditCommunity,
        },
      ],
    },
    {
      title: 'PREFERENCES',
      items: [
        {
          id: 'personalization',
          label: 'Personalization',
          icon: <Palette className="w-5 h-5" />,
          visible: canEditCommunity,
        },
        {
          id: 'notifications',
          label: 'Notifications',
          icon: <Bell className="w-5 h-5" />,
          visible: true,
        },
        {
          id: 'privacy',
          label: 'Privacy',
          icon: <Lock className="w-5 h-5" />,
          visible: isOwner || perms.manage_group_settings,
        },
        {
          id: 'danger',
          label: 'Danger Zone',
          icon: <AlertTriangle className="w-5 h-5" />,
          visible: true,
        },
      ],
    },
  ];

  const allSectionLabels: Record<GroupSettingsSectionId, string> = {
    menu: 'Server Settings',
    overview: 'Overview',
    personalization: 'Personalization',
    customization: 'Customization',
    integrations: 'Integrations',
    server_tag: 'Server Tag',
    server_template: 'Server Template',
    emoji: 'Emoji',
    stickers: 'Stickers',
    roles: 'Roles',
    members: 'Members',
    invites: 'Invites',
    channels: 'Channels',
    moderation: 'Moderation',
    automod: 'AutoMod',
    bans: 'Bans',
    security: 'Security',
    community: 'Enable Community',
    community_rules: 'Community Rules',
    welcome_screen: 'Welcome Screen',
    discovery: 'Discovery',
    notifications: 'Notifications',
    privacy: 'Privacy',
    audit: 'Audit Log',
    danger: 'Danger Zone',
  };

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

  const selectSettingRow = (id: GroupSettingsSectionId) => {
    setSection(id);
    setMobileMenuOpen(false);
  };

  const renderGroupedMenu = () => (
    <div className="space-y-4">
      {settingsGroups.map((grp) => {
        const visibleItems = grp.items.filter((i) => i.visible);
        if (visibleItems.length === 0) return null;
        return (
          <div key={grp.title} className="space-y-2">
            <h3 className="px-2 text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-400">
              {grp.title}
            </h3>
            <div className="rounded-[20px] bg-[#121215] divide-y divide-white/[0.07] overflow-hidden">
              {visibleItems.map((item) => {
                const active = !mobileMenuOpen && section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectSettingRow(item.id)}
                    className={`w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer active:bg-white/[0.07] ${
                      active
                        ? 'bg-white text-black'
                        : 'text-white hover:bg-white/[0.04]'
                    }`}
                  >
                    <span className="flex items-center gap-3.5 min-w-0">
                      <span className={active ? 'text-black shrink-0' : 'text-neutral-300 shrink-0'}>
                        {item.icon}
                      </span>
                      <span className="text-[15px] font-medium truncate">{item.label}</span>
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      {item.badge !== undefined && item.badge > 0 && (
                        <span
                          className={`px-2 py-0.5 rounded-full font-mono-tabular text-[11px] font-semibold ${
                            active ? 'bg-black/15 text-black' : 'bg-white/10 text-neutral-200'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                      <ChevronRight
                        className={`w-4 h-4 ${active ? 'text-black/70' : 'text-neutral-500'}`}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <AnimatePresence>
      {open && effectiveGroup && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.16 }}
          className="fixed inset-0 z-50 bg-[#050506] flex flex-col overflow-hidden"
        >
          <motion.div
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 18 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 18 }}
            transition={{ duration: reducedMotion ? 0 : 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="w-full h-full flex flex-col bg-[#050506] overflow-hidden"
          >
            {/* Dedicated Full-Screen Server Settings Header */}
            <header className="px-4 sm:px-6 pt-3 pb-3.5 border-b border-white/[0.08] bg-[#08080A] shrink-0">
              <div className="relative flex items-center justify-center min-h-[42px]">
                {mobileMenuOpen ? (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close group settings"
                    className="absolute left-0 min-h-[40px] min-w-[40px] rounded-full bg-[#151519] text-neutral-200 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(true)}
                    aria-label="Back to Server Settings"
                    className="lg:hidden absolute left-0 min-h-[40px] min-w-[40px] rounded-full bg-[#151519] text-neutral-200 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                )}

                {!mobileMenuOpen && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close group settings"
                    className="hidden lg:flex absolute left-0 min-h-[40px] min-w-[40px] rounded-full bg-[#151519] text-neutral-200 hover:text-white items-center justify-center cursor-pointer transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                )}

                <h2 className="font-display text-base sm:text-lg font-bold text-white text-center truncate px-14">
                  {mobileMenuOpen ? 'Server Settings' : allSectionLabels[section] || 'Server Settings'}
                </h2>

                {!mobileMenuOpen && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close settings"
                    className="lg:hidden absolute right-0 min-h-[40px] min-w-[40px] rounded-full bg-[#151519] text-neutral-200 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Community Logo & Name Underneath Centered Title */}
              <div className="mt-2.5 flex flex-col items-center justify-center gap-1.5">
                <div className="w-12 h-12 rounded-[16px] bg-[#18181D] overflow-hidden flex items-center justify-center text-lg font-bold text-white">
                  {iconUrl ? (
                    <img
                      src={iconUrl}
                      alt={effectiveGroup.name || 'Community logo'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span>{effectiveGroup.icon_emoji || (effectiveGroup.name || 'G').slice(0, 1).toUpperCase()}</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 max-w-full">
                  <span className="text-sm font-semibold text-white truncate">
                    {effectiveGroup.name || 'Community'}
                  </span>
                  {effectiveGroup.is_verified && (
                    <BadgeCheck className="w-4 h-4 text-white shrink-0" />
                  )}
                </div>
              </div>
            </header>

            {/* Body: Full-Screen Grouped Rounded Cards Menu + Section Detail View */}
            <div className="flex-1 min-h-0 flex overflow-hidden">
              {/* Grouped Rounded Cards Menu (Full-screen on mobile when mobileMenuOpen, sidebar on desktop) */}
              <nav
                aria-label="Group settings sections"
                className={`${
                  mobileMenuOpen ? 'block w-full' : 'hidden lg:block'
                } lg:w-80 xl:w-[340px] shrink-0 lg:border-r border-white/[0.08] bg-[#050506] overflow-y-auto px-4 py-5`}
              >
                <div className="max-w-lg mx-auto">{renderGroupedMenu()}</div>
              </nav>

              {/* Main Section Content */}
              <div
                className={`${
                  mobileMenuOpen ? 'hidden lg:block' : 'block'
                } flex-1 min-w-0 overflow-y-auto px-4 sm:px-8 py-5 sm:py-6 space-y-5`}
              >
                <div className="max-w-2xl mx-auto space-y-5">
                {workspace && !workspace.migration009Applied && (
                  <div className="p-3.5 rounded-xl bg-white/10 border border-white/30 text-xs text-white space-y-1">
                    <p className="font-semibold text-white">
                      Database Migration 009 Required for Full Community Tables
                    </p>
                    <p className="text-[#B3B3B3]">
                      Apply <code className="text-white">supabase/migrations/009_discord_community_upgrade.sql</code> in Supabase SQL Editor to enable custom roles, multiple channels, expiring invites, bans, and join requests.
                    </p>
                  </div>
                )}

                {bannerError && (
                  <div className="p-3 rounded-xl bg-white/10 border border-white/25 text-xs text-white">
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
                        <p className="mt-1 font-display text-xl font-bold font-mono-tabular text-white">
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
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white focus:outline-none focus:border-white/30 disabled:opacity-60"
                        />
                      </div>

                      <div>
                        <label className="block text-xs text-[#B3B3B3] mb-1">Description</label>
                        <textarea
                          rows={3}
                          value={description}
                          disabled={!perms.edit_group_info}
                          onChange={(e) => setDescription(e.target.value)}
                          className="w-full p-3 rounded-xl bg-black border border-[#292929] text-sm text-white focus:outline-none focus:border-white/30 disabled:opacity-60"
                        />
                      </div>

                      <div>
                        <label className="block text-xs text-[#B3B3B3] mb-1">Community Category</label>
                        <select
                          value={category}
                          disabled={!perms.edit_group_info}
                          onChange={(e) => setCategory(e.target.value)}
                          className="w-full min-h-[42px] px-3 rounded-xl bg-black border border-[#292929] text-sm text-white focus:outline-none focus:border-white/30 disabled:opacity-60"
                        >
                          {GROUP_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>

                      {isPlatformAdmin && (
                        <div className="p-3.5 rounded-xl bg-[#111111] border border-white/30 space-y-2">
                          <p className="text-xs font-semibold text-white flex items-center gap-1.5">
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

                      {/* Default Notifications — selected radio card turns BLUE with white text */}
                      <div className="rounded-[20px] bg-[#111111] border border-white/10 p-4 space-y-2.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                          Default Notification Settings
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {[
                            {
                              id: 'all' as const,
                              title: 'All Messages',
                              desc: 'Notify members for every message sent.',
                            },
                            {
                              id: 'mentions' as const,
                              title: 'Only @mentions',
                              desc: 'Notify members only when mentioned.',
                            },
                          ].map((opt) => {
                            const selected = defaultNotifications === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                disabled={!perms.manage_group_settings && !perms.edit_group_info}
                                onClick={() => setDefaultNotifications(opt.id)}
                                className={`p-3.5 rounded-[18px] border text-left flex items-center justify-between gap-3 transition cursor-pointer disabled:opacity-60 ${
                                  selected
                                    ? 'bg-[#2563EB] border-[#2563EB] text-white'
                                    : 'bg-black border-white/12 text-neutral-200 hover:border-white/30'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold">{opt.title}</div>
                                  <div
                                    className={`text-[11px] mt-0.5 ${
                                      selected ? 'text-white/85' : 'text-neutral-500'
                                    }`}
                                  >
                                    {opt.desc}
                                  </div>
                                </div>
                                <span
                                  aria-hidden="true"
                                  className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                    selected ? 'border-white bg-white text-[#2563EB]' : 'border-white/30'
                                  }`}
                                >
                                  {selected && <Check className="w-3 h-3 stroke-[3]" />}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Inactive Settings */}
                      <div className="rounded-[20px] bg-[#111111] border border-white/10 p-4 space-y-3">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                          Inactive Settings
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] text-neutral-400 mb-1">
                              Inactive Channel
                            </label>
                            <select
                              value={inactiveChannelId}
                              disabled={!perms.manage_group_settings && !perms.edit_group_info}
                              onChange={(e) => setInactiveChannelId(e.target.value)}
                              className="w-full h-11 px-3 rounded-[14px] bg-black border border-white/15 text-xs text-white focus:outline-none disabled:opacity-60"
                            >
                              <option value="">No inactive channel</option>
                              {channelsList
                                .filter((c) => c.channel_type === 'voice')
                                .map((ch) => (
                                  <option key={ch.id} value={ch.id}>
                                    {ch.name}
                                  </option>
                                ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] text-neutral-400 mb-1">
                              Inactive Timeout
                            </label>
                            <select
                              value={inactiveTimeoutSeconds}
                              disabled={!perms.manage_group_settings && !perms.edit_group_info}
                              onChange={(e) => setInactiveTimeoutSeconds(Number(e.target.value))}
                              className="w-full h-11 px-3 rounded-[14px] bg-black border border-white/15 text-xs text-white focus:outline-none disabled:opacity-60"
                            >
                              <option value={60}>1 minute</option>
                              <option value={300}>5 minutes</option>
                              <option value={900}>15 minutes</option>
                              <option value={1800}>30 minutes</option>
                              <option value={3600}>1 hour</option>
                            </select>
                          </div>
                        </div>
                      </div>

                      {/* System Messages */}
                      <div className="rounded-[20px] bg-[#111111] border border-white/10 p-4 space-y-3">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                          System Messages
                        </div>
                        <div>
                          <label className="block text-[11px] text-neutral-400 mb-1">
                            System Message Channel
                          </label>
                          <select
                            value={systemChannelId}
                            disabled={!perms.manage_group_settings && !perms.edit_group_info}
                            onChange={(e) => setSystemChannelId(e.target.value)}
                            className="w-full h-11 px-3 rounded-[14px] bg-black border border-white/15 text-xs text-white focus:outline-none disabled:opacity-60"
                          >
                            <option value="">No system messages</option>
                            {channelsList
                              .filter((c) => c.channel_type !== 'voice')
                              .map((ch) => (
                                <option key={ch.id} value={ch.id}>
                                  #{ch.name}
                                </option>
                              ))}
                          </select>
                        </div>
                        <div className="divide-y divide-white/[0.06]">
                          {[
                            {
                              label: 'Welcome Messages',
                              value: systemWelcomeMessages,
                              set: setSystemWelcomeMessages,
                            },
                            {
                              label: 'Welcome Sticker Prompts',
                              value: systemWelcomeStickers,
                              set: setSystemWelcomeStickers,
                            },
                            {
                              label: 'Boost Messages',
                              value: systemBoostMessages,
                              set: setSystemBoostMessages,
                            },
                            {
                              label: 'Helpful Setup Tips',
                              value: systemSetupTips,
                              set: setSystemSetupTips,
                            },
                          ].map((row) => (
                            <button
                              key={row.label}
                              type="button"
                              role="switch"
                              aria-checked={row.value}
                              disabled={!perms.manage_group_settings && !perms.edit_group_info}
                              onClick={() => row.set((v) => !v)}
                              className="w-full py-2.5 flex items-center justify-between text-xs text-white cursor-pointer disabled:opacity-60"
                            >
                              <span>{row.label}</span>
                              <span
                                className={`w-10 h-6 rounded-full p-0.5 flex items-center transition ${
                                  row.value ? 'bg-white justify-end' : 'bg-[#2C2C33] justify-start'
                                }`}
                              >
                                <span
                                  className={`w-5 h-5 rounded-full ${
                                    row.value ? 'bg-black' : 'bg-neutral-400'
                                  }`}
                                />
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Boost Progress Bar Toggle */}
                      <div className="rounded-[20px] bg-[#111111] border border-white/10 p-4 space-y-2.5">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={showBoostProgressBar}
                          disabled={!perms.manage_group_settings && !perms.edit_group_info}
                          onClick={() => setShowBoostProgressBar((v) => !v)}
                          className="w-full flex items-center justify-between gap-3 text-left cursor-pointer disabled:opacity-60"
                        >
                          <div>
                            <div className="text-sm font-medium text-white">Show Boost Progress Bar</div>
                            <div className="text-xs text-neutral-400">
                              Display Level {effectiveGroup.boost_level ?? 0} progress inside the channel sidebar.
                            </div>
                          </div>
                          <span
                            className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition ${
                              showBoostProgressBar
                                ? 'bg-white justify-end'
                                : 'bg-[#2C2C33] justify-start'
                            }`}
                          >
                            <span
                              className={`w-5 h-5 rounded-full ${
                                showBoostProgressBar ? 'bg-black' : 'bg-neutral-400'
                              }`}
                            />
                          </span>
                        </button>
                        {showBoostProgressBar && (
                          <div className="pt-1">
                            <div className="flex justify-between text-[11px] text-neutral-400 mb-1 tabular-nums">
                              <span>Level {effectiveGroup.boost_level ?? 0}</span>
                              <span>{effectiveGroup.boost_count ?? 0} Boosts</span>
                            </div>
                            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-white transition-all"
                                style={{
                                  width: `${Math.min(100, (((effectiveGroup.boost_count ?? 0) % 5) / 5) * 100)}%`,
                                }}
                              />
                            </div>
                          </div>
                        )}
                      </div>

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
                                default_notifications: defaultNotifications,
                                inactive_channel_id: inactiveChannelId || null,
                                inactive_timeout_seconds: inactiveTimeoutSeconds,
                                system_channel_id: systemChannelId || null,
                                system_welcome_messages: systemWelcomeMessages,
                                system_welcome_stickers: systemWelcomeStickers,
                                system_boost_messages: systemBoostMessages,
                                system_setup_tips: systemSetupTips,
                                show_boost_progress_bar: showBoostProgressBar,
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
                          className="min-h-[44px] px-6 rounded-[16px] bg-white hover:bg-neutral-200 text-black text-xs font-semibold cursor-pointer disabled:opacity-50"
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
                            ? 'hover:border-white/30 cursor-pointer'
                            : 'opacity-50 cursor-not-allowed pointer-events-none'
                        }`}
                      >
                        <Upload className="w-4 h-4 text-white shrink-0" />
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
                            ? 'hover:border-white/30 cursor-pointer'
                            : 'opacity-50 cursor-not-allowed pointer-events-none'
                        }`}
                      >
                        <ImageIcon className="w-4 h-4 text-white shrink-0" />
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
                                ? 'bg-white text-black border-white/30'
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
                        className="min-h-[42px] px-5 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold cursor-pointer"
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
                      <div className="space-y-3">
                        <button
                          type="button"
                          onClick={() => setRoleWizardOpen(true)}
                          className="w-full h-12 px-4 rounded-[18px] bg-white text-black text-xs font-bold flex items-center justify-center gap-2 hover:bg-neutral-200 transition cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          New Role Wizard (3 Steps)
                        </button>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (newRoleName.trim().length < 2) return;
                          setSaving(true);
                          try {
                            const created = await api.createCustomGroupRole(effectiveGroup.id, {
                              name: newRoleName.trim(),
                              color: newRoleColor,
                              icon_emoji: newRoleIcon.trim() || null,
                              permissions: {},
                            });
                            setNewRoleName('');
                            setNewRoleIcon('');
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
                          value={newRoleIcon}
                          onChange={(e) => setNewRoleIcon(e.target.value)}
                          placeholder="Icon"
                          maxLength={4}
                          aria-label="Custom role icon"
                          className="w-14 min-h-[38px] px-2 text-center rounded-lg bg-black border border-[#292929] text-xs text-white focus:outline-none focus:border-white/30"
                        />
                        <input
                          type="text"
                          value={newRoleName}
                          onChange={(e) => setNewRoleName(e.target.value)}
                          placeholder="New custom role name (e.g. Squad Captain)"
                          className="flex-1 min-w-[160px] min-h-[38px] px-3 rounded-lg bg-black border border-[#292929] text-xs text-white focus:outline-none focus:border-white/30"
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
                          className="min-h-[38px] px-3.5 rounded-lg bg-white hover:bg-neutral-200 text-black text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Create Role
                        </button>
                      </form>
                      </div>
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
                                ? 'bg-[#181818] border-white/30 text-white'
                                : 'bg-[#111111] border-[#292929] text-[#B3B3B3] hover:text-white'
                            }`}
                          >
                            <span className="flex items-center gap-2 truncate">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: r.color }}
                              />
                              {r.icon_emoji && <span className="shrink-0">{r.icon_emoji}</span>}
                              <span className="truncate">{r.name}</span>
                            </span>
                            <span className="text-[10px] text-[#777777]">
                              {r.is_system ? 'System' : `#${r.position ?? 0}`}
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
                                {selectedRole.icon_emoji && <span>{selectedRole.icon_emoji}</span>}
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
                                  className="px-2.5 py-1 rounded-lg bg-white/10 text-white text-xs cursor-pointer disabled:opacity-45"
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
                                      className="w-4 h-4 accent-white shrink-0"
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
                          className="w-full min-h-[38px] pl-8 pr-3 rounded-xl bg-black border border-[#292929] text-xs text-white focus:outline-none focus:border-white/30"
                        />
                      </div>
                    </div>

                    {invitableFriends.length > 0 && perms.invite_members && (
                      <div className="p-3 rounded-xl bg-[#111111] border border-[#292929] flex flex-wrap items-center gap-2">
                        <UserPlus className="w-4 h-4 text-white shrink-0" />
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
                          className="min-h-[38px] px-4 rounded-lg bg-white hover:bg-neutral-200 text-black text-xs font-semibold disabled:opacity-45 cursor-pointer"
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
                                    <Crown className="w-3 h-3 text-white" />
                                  )}
                                  {displayRole === 'admin' && (
                                    <ShieldAlert className="w-3 h-3 text-neutral-200" />
                                  )}
                                  {displayRole === 'moderator' && (
                                    <Shield className="w-3 h-3 text-neutral-300" />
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
                                      <span className="text-white">Muted</span>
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
                                    className="h-8 px-2.5 rounded-lg bg-white/10 text-white hover:bg-white/10 text-[11px] font-semibold cursor-pointer"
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
                                    className="h-8 px-2.5 rounded-lg bg-white text-black text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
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
                            className="min-h-[36px] px-3 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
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
                            className="min-h-[38px] px-4 rounded-lg bg-white hover:bg-neutral-200 text-black text-xs font-semibold cursor-pointer"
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
                                    className="px-2.5 py-1.5 rounded-lg bg-white/10 text-white text-xs cursor-pointer disabled:opacity-45"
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
                                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-neutral-200 text-black text-xs font-semibold cursor-pointer disabled:opacity-45"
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

                {/* 6. CHANNELS & CATEGORIES */}
                {section === 'channels' && (
                  <div className="space-y-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-display text-base font-bold text-white">
                          Channels & Categories ({channelsList.length})
                        </h3>
                        <p className="text-xs text-[#B3B3B3]">
                          Create, rename, delete, drag to reorder, move channels across categories, and control role access.
                        </p>
                      </div>
                      {(perms.manage_channels || perms.create_channels || perms.manage_categories) && (
                        <div className="relative shrink-0">
                          <button
                            type="button"
                            onClick={() => setCreateMenuOpen((v) => !v)}
                            className="h-10 px-4 rounded-full bg-white text-black text-xs font-bold flex items-center gap-1.5 hover:bg-neutral-200 transition cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                            Create
                          </button>
                          {createMenuOpen && (
                            <div className="absolute right-0 mt-2 w-56 rounded-[18px] bg-[#141419] border border-white/15 p-1.5 z-30 shadow-xl space-y-0.5">
                              {[
                                { label: 'Create Text Channel', type: 'text' as const },
                                { label: 'Create Voice Channel', type: 'voice' as const },
                                { label: 'Create Announcement Channel', type: 'announcement' as const },
                              ].map((opt) => (
                                <button
                                  key={opt.type}
                                  type="button"
                                  onClick={() => {
                                    setNewChType(opt.type);
                                    setCreateMenuOpen(false);
                                    setBannerNotice(`Ready to create a ${opt.type} channel below.`);
                                  }}
                                  className="w-full px-3 py-2.5 rounded-[12px] text-left text-xs font-medium text-white hover:bg-white/10 cursor-pointer flex items-center gap-2"
                                >
                                  {opt.type === 'voice' ? (
                                    <Volume2 className="w-3.5 h-3.5 text-neutral-300" />
                                  ) : opt.type === 'announcement' ? (
                                    <Megaphone className="w-3.5 h-3.5 text-neutral-300" />
                                  ) : (
                                    <Hash className="w-3.5 h-3.5 text-neutral-300" />
                                  )}
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {(perms.manage_categories || perms.manage_channels) && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!newCatName.trim()) return;
                          setSaving(true);
                          setBannerError(null);
                          try {
                            await api.createGroupCategory(effectiveGroup.id, newCatName.trim());
                            setNewCatName('');
                            await notifySaved('Category created.');
                          } catch (err) {
                            setBannerError(api.extractApiErrorMessage(err));
                          } finally {
                            setSaving(false);
                          }
                        }}
                        className="p-3.5 rounded-xl bg-[#111111] border border-white/12 flex flex-wrap gap-2"
                      >
                        <input
                          type="text"
                          value={newCatName}
                          onChange={(e) => setNewCatName(e.target.value)}
                          placeholder="New category (e.g. TOURNAMENTS)"
                          className="flex-1 min-w-[180px] min-h-[38px] px-3 rounded-lg bg-black border border-white/15 text-xs text-white focus:outline-none focus:border-white"
                        />
                        <button
                          type="submit"
                          disabled={saving || !newCatName.trim()}
                          className="min-h-[38px] px-4 rounded-lg bg-white text-black text-xs font-semibold cursor-pointer disabled:opacity-45"
                        >
                          + Create Category
                        </button>
                      </form>
                    )}

                    {categoriesList.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-neutral-300 uppercase tracking-wider">
                          Categories ({categoriesList.length}) — drag to reorder or drop a channel here
                        </p>
                        {categoriesList.map((cat, idx) => {
                          const canEditCat = Boolean(perms.manage_categories || perms.manage_channels);
                          const isEditingCat = editingCatId === cat.id;
                          return (
                            <div
                              key={cat.id}
                              draggable={canEditCat && !isEditingCat && !saving}
                              onDragStart={(e) => {
                                if (!canEditCat) return;
                                setDraggingCatId(cat.id);
                                e.dataTransfer.setData('text/plain', `cat:${cat.id}`);
                              }}
                              onDragOver={(e) => {
                                if (!canEditCat) return;
                                e.preventDefault();
                                setDragOverCatId(cat.id);
                              }}
                              onDragLeave={() => setDragOverCatId((prev) => (prev === cat.id ? null : prev))}
                              onDrop={async (e) => {
                                e.preventDefault();
                                setDragOverCatId(null);
                                if (!canEditCat) return;
                                const raw = e.dataTransfer.getData('text/plain');
                                if (raw.startsWith('ch:') || draggingChId) {
                                  const chId = raw.startsWith('ch:') ? raw.slice(3) : draggingChId;
                                  setDraggingChId(null);
                                  if (!chId) return;
                                  setSaving(true);
                                  setBannerError(null);
                                  try {
                                    await api.updateGroupChannel(effectiveGroup.id, chId, {
                                      category_id: cat.id,
                                    });
                                    await notifySaved(`Moved channel into ${cat.name}.`);
                                  } catch (err) {
                                    setBannerError(api.extractApiErrorMessage(err));
                                  } finally {
                                    setSaving(false);
                                  }
                                  return;
                                }
                                const fromId = raw.startsWith('cat:') ? raw.slice(4) : draggingCatId;
                                setDraggingCatId(null);
                                if (!fromId || fromId === cat.id) return;
                                const ids = categoriesList.map((c) => c.id);
                                const fromIdx = ids.indexOf(fromId);
                                const toIdx = ids.indexOf(cat.id);
                                if (fromIdx === -1 || toIdx === -1) return;
                                ids.splice(fromIdx, 1);
                                ids.splice(toIdx, 0, fromId);
                                setSaving(true);
                                setBannerError(null);
                                try {
                                  await api.reorderGroupCategories(effectiveGroup.id, ids);
                                  await notifySaved('Categories reordered.');
                                } catch (err) {
                                  setBannerError(api.extractApiErrorMessage(err));
                                } finally {
                                  setSaving(false);
                                }
                              }}
                              onDragEnd={() => {
                                setDraggingCatId(null);
                                setDragOverCatId(null);
                              }}
                              className={`px-3 py-2.5 rounded-xl bg-[#111111] border flex flex-wrap items-center justify-between gap-2 transition ${
                                dragOverCatId === cat.id
                                  ? 'border-white bg-white/10'
                                  : 'border-white/12'
                              }`}
                            >
                              {isEditingCat ? (
                                <form
                                  onSubmit={async (e) => {
                                    e.preventDefault();
                                    if (!editingCatName.trim()) return;
                                    setSaving(true);
                                    setBannerError(null);
                                    try {
                                      await api.updateGroupCategory(effectiveGroup.id, cat.id, {
                                        name: editingCatName.trim(),
                                      });
                                      setEditingCatId(null);
                                      await notifySaved('Category renamed.');
                                    } catch (err) {
                                      setBannerError(api.extractApiErrorMessage(err));
                                    } finally {
                                      setSaving(false);
                                    }
                                  }}
                                  className="flex items-center gap-2 flex-1 min-w-[200px]"
                                >
                                  <input
                                    type="text"
                                    value={editingCatName}
                                    onChange={(e) => setEditingCatName(e.target.value)}
                                    className="flex-1 min-h-[34px] px-2.5 rounded-lg bg-black border border-white/25 text-xs text-white focus:outline-none focus:border-white"
                                    autoFocus
                                  />
                                  <button
                                    type="submit"
                                    disabled={saving || !editingCatName.trim()}
                                    className="h-8 px-3 rounded-lg bg-white text-black text-xs font-semibold cursor-pointer disabled:opacity-45"
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingCatId(null)}
                                    className="h-8 px-2.5 rounded-lg border border-white/15 text-xs text-neutral-300 cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </form>
                              ) : (
                                <div className="flex items-center gap-2 min-w-0">
                                  {canEditCat && (
                                    <GripVertical className="w-3.5 h-3.5 text-neutral-500 cursor-grab shrink-0" />
                                  )}
                                  <span className="text-xs font-semibold text-white tracking-wide truncate">
                                    {cat.name}
                                  </span>
                                  {cat.is_private && (
                                    <Lock className="w-3 h-3 text-neutral-400 shrink-0" />
                                  )}
                                  <span className="text-[10px] text-neutral-500 tabular-nums">
                                    ({channelsList.filter((ch) => ch.category_id === cat.id).length})
                                  </span>
                                </div>
                              )}
                              {canEditCat && !isEditingCat && (
                                <div className="flex items-center gap-1 flex-wrap">
                                  {onOpenPermissions && (
                                    <button
                                      type="button"
                                      onClick={() => onOpenPermissions('category', cat.id)}
                                      className="p-1.5 rounded-lg bg-black border border-white/15 text-neutral-300 hover:text-white cursor-pointer"
                                      aria-label={`Manage permissions for ${cat.name}`}
                                      title="Manage permissions"
                                    >
                                      <Shield className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={async () => {
                                      setSaving(true);
                                      setBannerError(null);
                                      try {
                                        const res = await api.syncCategoryPermissions(
                                          effectiveGroup.id,
                                          cat.id
                                        );
                                        await notifySaved(
                                          `Synced ${cat.name} permissions to ${res.syncedChannels} channel(s).`
                                        );
                                      } catch (err) {
                                        setBannerError(api.extractApiErrorMessage(err));
                                      } finally {
                                        setSaving(false);
                                      }
                                    }}
                                    className="p-1.5 rounded-lg bg-black border border-white/15 text-neutral-300 hover:text-white cursor-pointer disabled:opacity-45"
                                    aria-label={`Sync permissions for ${cat.name}`}
                                    title="Sync permissions to child channels"
                                  >
                                    <RefreshCw className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingCatId(cat.id);
                                      setEditingCatName(cat.name);
                                    }}
                                    className="p-1.5 rounded-lg bg-black border border-white/15 text-neutral-300 hover:text-white cursor-pointer"
                                    aria-label={`Rename ${cat.name}`}
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === 0 || saving}
                                    onClick={async () => {
                                      const ids = categoriesList.map((c) => c.id);
                                      [ids[idx - 1], ids[idx]] = [ids[idx], ids[idx - 1]];
                                      setSaving(true);
                                      try {
                                        await api.reorderGroupCategories(effectiveGroup.id, ids);
                                        await notifySaved('Categories reordered.');
                                      } catch (err) {
                                        setBannerError(api.extractApiErrorMessage(err));
                                      } finally {
                                        setSaving(false);
                                      }
                                    }}
                                    className="p-1.5 rounded-lg bg-black border border-white/15 text-neutral-300 hover:text-white disabled:opacity-35 cursor-pointer"
                                    aria-label={`Move ${cat.name} up`}
                                  >
                                    <ArrowUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === categoriesList.length - 1 || saving}
                                    onClick={async () => {
                                      const ids = categoriesList.map((c) => c.id);
                                      [ids[idx], ids[idx + 1]] = [ids[idx + 1], ids[idx]];
                                      setSaving(true);
                                      try {
                                        await api.reorderGroupCategories(effectiveGroup.id, ids);
                                        await notifySaved('Categories reordered.');
                                      } catch (err) {
                                        setBannerError(api.extractApiErrorMessage(err));
                                      } finally {
                                        setSaving(false);
                                      }
                                    }}
                                    className="p-1.5 rounded-lg bg-black border border-white/15 text-neutral-300 hover:text-white disabled:opacity-35 cursor-pointer"
                                    aria-label={`Move ${cat.name} down`}
                                  >
                                    <ArrowDown className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={async () => {
                                      setSaving(true);
                                      try {
                                        await api.deleteGroupCategory(effectiveGroup.id, cat.id);
                                        await notifySaved('Category deleted.');
                                      } catch (err) {
                                        setBannerError(api.extractApiErrorMessage(err));
                                      } finally {
                                        setSaving(false);
                                      }
                                    }}
                                    className="p-1.5 rounded-lg bg-white/10 text-neutral-300 hover:text-white cursor-pointer disabled:opacity-45"
                                    aria-label={`Delete ${cat.name}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {(perms.manage_channels || perms.create_channels) && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!newChName.trim()) return;
                          setSaving(true);
                          setBannerError(null);
                          try {
                            await api.createGroupChannel(effectiveGroup.id, {
                              name: newChName.trim(),
                              description: newChDesc.trim(),
                              channel_type: newChType,
                              category_id: newChCategoryId || null,
                              is_private: newChPrivate || newChType === 'staff',
                              is_readonly: newChReadonly || newChType === 'announcement',
                              allowed_roles: newChPrivate
                                ? newChAllowedRoles.length > 0
                                  ? newChAllowedRoles
                                  : ['owner', 'admin']
                                : ['owner', 'admin', 'moderator', 'staff', 'member'],
                              slowmode_seconds: newChSlowmode,
                            });
                            setNewChName('');
                            setNewChDesc('');
                            setNewChSlowmode(0);
                            setNewChPrivate(false);
                            setNewChAllowedRoles(['owner', 'admin', 'moderator', 'staff', 'member']);
                            await notifySaved('Channel created.');
                          } catch (err) {
                            setBannerError(api.extractApiErrorMessage(err));
                          } finally {
                            setSaving(false);
                          }
                        }}
                        className="p-3.5 rounded-xl bg-[#111111] border border-white/12 space-y-3"
                      >
                        <p className="text-xs font-semibold text-white">Create New Channel</p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={newChName}
                            onChange={(e) => setNewChName(e.target.value)}
                            placeholder="Channel name (e.g. memes)"
                            className="min-h-[38px] px-3 rounded-lg bg-black border border-white/15 text-xs text-white focus:outline-none focus:border-white"
                          />
                          <select
                            value={newChType}
                            onChange={(e) => setNewChType(e.target.value as GroupChannelType)}
                            className="min-h-[38px] px-3 rounded-lg bg-black border border-white/15 text-xs text-white"
                          >
                            <option value="text">Text Channel</option>
                            <option value="announcement">Announcement Channel</option>
                            <option value="media">Media & Clips</option>
                            <option value="memes">Memes</option>
                            <option value="staff">Private Staff Room</option>
                            <option value="voice">Voice Room</option>
                          </select>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <select
                            value={newChCategoryId}
                            onChange={(e) => setNewChCategoryId(e.target.value)}
                            className="min-h-[38px] px-3 rounded-lg bg-black border border-white/15 text-xs text-white"
                          >
                            <option value="">No category</option>
                            {categoriesList.map((cat) => (
                              <option key={cat.id} value={cat.id}>
                                {cat.name}
                              </option>
                            ))}
                          </select>
                          <select
                            value={newChSlowmode}
                            onChange={(e) => setNewChSlowmode(Number(e.target.value))}
                            className="min-h-[38px] px-3 rounded-lg bg-black border border-white/15 text-xs text-white"
                          >
                            <option value={0}>Slowmode: Off</option>
                            <option value={5}>Slowmode: 5s</option>
                            <option value={15}>Slowmode: 15s</option>
                            <option value={30}>Slowmode: 30s</option>
                            <option value={60}>Slowmode: 60s</option>
                          </select>
                        </div>
                        <input
                          type="text"
                          value={newChDesc}
                          onChange={(e) => setNewChDesc(e.target.value)}
                          placeholder="Short topic or rules description..."
                          className="w-full min-h-[38px] px-3 rounded-lg bg-black border border-white/15 text-xs text-white"
                        />
                        <div className="flex flex-wrap items-center gap-4 text-xs text-[#B3B3B3]">
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={newChPrivate}
                              onChange={(e) => setNewChPrivate(e.target.checked)}
                              className="accent-white"
                            />
                            Private Channel
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={newChReadonly}
                              onChange={(e) => setNewChReadonly(e.target.checked)}
                              className="accent-white"
                            />
                            Read-Only for regular members
                          </label>
                        </div>
                        {newChPrivate && (
                          <div className="space-y-1.5 pt-1 border-t border-white/10">
                            <p className="text-[11px] font-semibold text-neutral-300">
                              Allowed Roles
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {(['owner', 'admin', 'moderator', 'staff', 'member'] as const).map(
                                (r) => {
                                  const checked = newChAllowedRoles.includes(r);
                                  return (
                                    <label
                                      key={r}
                                      className={`px-2.5 py-1 rounded-lg border text-[11px] capitalize cursor-pointer flex items-center gap-1.5 ${
                                        checked
                                          ? 'bg-white text-black border-white font-semibold'
                                          : 'bg-black text-neutral-300 border-white/15'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        disabled={r === 'owner'}
                                        onChange={(e) => {
                                          setNewChAllowedRoles((prev) =>
                                            e.target.checked
                                              ? Array.from(new Set([...prev, r]))
                                              : prev.filter((item) => item !== r)
                                          );
                                        }}
                                        className="sr-only"
                                      />
                                      {r}
                                    </label>
                                  );
                                }
                              )}
                            </div>
                          </div>
                        )}
                        <button
                          type="submit"
                          disabled={saving || !newChName.trim()}
                          className="min-h-[38px] px-4 rounded-lg bg-white text-black text-xs font-semibold cursor-pointer disabled:opacity-45"
                        >
                          + Create Channel
                        </button>
                      </form>
                    )}

                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-neutral-300 uppercase tracking-wider">
                        Channels ({channelsList.length}) — drag to reorder or drop onto a category
                      </p>
                      {channelsList.map((ch, idx) => {
                        const isEditingCh = editingChId === ch.id;
                        return (
                          <div
                            key={ch.id}
                            draggable={perms.manage_channels && !isEditingCh && !saving}
                            onDragStart={(e) => {
                              if (!perms.manage_channels) return;
                              setDraggingChId(ch.id);
                              e.dataTransfer.setData('text/plain', `ch:${ch.id}`);
                            }}
                            onDragOver={(e) => {
                              if (!perms.manage_channels) return;
                              e.preventDefault();
                              setDragOverChId(ch.id);
                            }}
                            onDragLeave={() => setDragOverChId((prev) => (prev === ch.id ? null : prev))}
                            onDrop={async (e) => {
                              e.preventDefault();
                              setDragOverChId(null);
                              if (!perms.manage_channels) return;
                              const raw = e.dataTransfer.getData('text/plain');
                              const fromId = raw.startsWith('ch:') ? raw.slice(3) : draggingChId;
                              setDraggingChId(null);
                              if (!fromId || fromId === ch.id) return;
                              const ids = channelsList.map((c) => c.id);
                              const fromIdx = ids.indexOf(fromId);
                              const toIdx = ids.indexOf(ch.id);
                              if (fromIdx === -1 || toIdx === -1) return;
                              ids.splice(fromIdx, 1);
                              ids.splice(toIdx, 0, fromId);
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
                            onDragEnd={() => {
                              setDraggingChId(null);
                              setDragOverChId(null);
                            }}
                            className={`p-3 rounded-xl bg-[#111111] border space-y-3 transition ${
                              dragOverChId === ch.id
                                ? 'border-white bg-white/10'
                                : 'border-white/12'
                            }`}
                          >
                            {isEditingCh ? (
                              <form
                                onSubmit={async (e) => {
                                  e.preventDefault();
                                  if (!editingChName.trim()) return;
                                  setSaving(true);
                                  setBannerError(null);
                                  try {
                                    await api.updateGroupChannel(effectiveGroup.id, ch.id, {
                                      name: editingChName.trim(),
                                      description: editingChDesc.trim(),
                                      channel_type: editingChType,
                                      category_id: editingChCategoryId || null,
                                      is_private: editingChPrivate,
                                      is_readonly: editingChReadonly,
                                      slowmode_seconds: editingChSlowmode,
                                      allowed_roles: editingChPrivate
                                        ? Array.from(new Set(['owner', ...editingChAllowedRoles]))
                                        : ['owner', 'admin', 'moderator', 'staff', 'member'],
                                    });
                                    setEditingChId(null);
                                    await notifySaved('Channel updated.');
                                  } catch (err) {
                                    setBannerError(api.extractApiErrorMessage(err));
                                  } finally {
                                    setSaving(false);
                                  }
                                }}
                                className="space-y-2.5"
                              >
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <input
                                    type="text"
                                    value={editingChName}
                                    onChange={(e) => setEditingChName(e.target.value)}
                                    className="min-h-[36px] px-3 rounded-lg bg-black border border-white/25 text-xs text-white"
                                    placeholder="Channel name"
                                  />
                                  <select
                                    value={editingChType}
                                    onChange={(e) =>
                                      setEditingChType(e.target.value as GroupChannelType)
                                    }
                                    className="min-h-[36px] px-3 rounded-lg bg-black border border-white/15 text-xs text-white"
                                  >
                                    <option value="general">General</option>
                                    <option value="text">Text Channel</option>
                                    <option value="announcement">Announcement</option>
                                    <option value="media">Media</option>
                                    <option value="memes">Memes</option>
                                    <option value="staff">Staff</option>
                                    <option value="voice">Voice Room</option>
                                  </select>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <select
                                    value={editingChCategoryId}
                                    onChange={(e) => setEditingChCategoryId(e.target.value)}
                                    className="min-h-[36px] px-3 rounded-lg bg-black border border-white/15 text-xs text-white"
                                  >
                                    <option value="">Uncategorized</option>
                                    {categoriesList.map((c) => (
                                      <option key={c.id} value={c.id}>
                                        {c.name}
                                      </option>
                                    ))}
                                  </select>
                                  <select
                                    value={editingChSlowmode}
                                    onChange={(e) => setEditingChSlowmode(Number(e.target.value))}
                                    className="min-h-[36px] px-3 rounded-lg bg-black border border-white/15 text-xs text-white"
                                  >
                                    <option value={0}>Slowmode: Off</option>
                                    <option value={5}>Slowmode: 5s</option>
                                    <option value={15}>Slowmode: 15s</option>
                                    <option value={30}>Slowmode: 30s</option>
                                    <option value={60}>Slowmode: 60s</option>
                                  </select>
                                </div>
                                <input
                                  type="text"
                                  value={editingChDesc}
                                  onChange={(e) => setEditingChDesc(e.target.value)}
                                  className="w-full min-h-[36px] px-3 rounded-lg bg-black border border-white/15 text-xs text-white"
                                  placeholder="Channel description"
                                />
                                <div className="flex flex-wrap items-center gap-4 text-xs text-neutral-300">
                                  <label className="flex items-center gap-1.5 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={editingChPrivate}
                                      onChange={(e) => setEditingChPrivate(e.target.checked)}
                                      className="accent-white"
                                    />
                                    Private Channel
                                  </label>
                                  <label className="flex items-center gap-1.5 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={editingChReadonly}
                                      onChange={(e) => setEditingChReadonly(e.target.checked)}
                                      className="accent-white"
                                    />
                                    Read-Only
                                  </label>
                                </div>
                                {editingChPrivate && (
                                  <div className="flex flex-wrap gap-1.5">
                                    {(['owner', 'admin', 'moderator', 'staff', 'member'] as const).map(
                                      (r) => {
                                        const checked = editingChAllowedRoles.includes(r);
                                        return (
                                          <label
                                            key={r}
                                            className={`px-2.5 py-1 rounded-lg border text-[11px] capitalize cursor-pointer ${
                                              checked
                                                ? 'bg-white text-black border-white font-semibold'
                                                : 'bg-black text-neutral-300 border-white/15'
                                            }`}
                                          >
                                            <input
                                              type="checkbox"
                                              checked={checked}
                                              disabled={r === 'owner'}
                                              onChange={(e) => {
                                                setEditingChAllowedRoles((prev) =>
                                                  e.target.checked
                                                    ? Array.from(new Set([...prev, r]))
                                                    : prev.filter((item) => item !== r)
                                                );
                                              }}
                                              className="sr-only"
                                            />
                                            {r}
                                          </label>
                                        );
                                      }
                                    )}
                                  </div>
                                )}
                                <div className="flex items-center gap-2">
                                  <button
                                    type="submit"
                                    disabled={saving || !editingChName.trim()}
                                    className="h-8 px-3.5 rounded-lg bg-white text-black text-xs font-semibold cursor-pointer disabled:opacity-45"
                                  >
                                    Save Channel
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingChId(null)}
                                    className="h-8 px-3 rounded-lg border border-white/15 text-xs text-neutral-300 cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </form>
                            ) : (
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {perms.manage_channels && (
                                    <GripVertical className="w-3.5 h-3.5 text-neutral-500 cursor-grab shrink-0" />
                                  )}
                                  {ch.channel_type === 'voice' ? (
                                    <Volume2 className="w-4 h-4 text-white shrink-0" />
                                  ) : ch.channel_type === 'announcement' ? (
                                    <Megaphone className="w-4 h-4 text-white shrink-0" />
                                  ) : ch.is_private ? (
                                    <Lock className="w-4 h-4 text-neutral-300 shrink-0" />
                                  ) : (
                                    <Hash className="w-4 h-4 text-neutral-300 shrink-0" />
                                  )}
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-white truncate">
                                      {ch.channel_type === 'voice' ? ch.name : `#${ch.name}`}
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
                                  <div className="flex items-center gap-1 flex-wrap">
                                    {categoriesList.length > 0 && (
                                      <select
                                        value={ch.category_id || ''}
                                        onChange={async (e) => {
                                          setSaving(true);
                                          try {
                                            await api.updateGroupChannel(effectiveGroup.id, ch.id, {
                                              category_id: e.target.value || null,
                                            });
                                            await notifySaved('Channel moved.');
                                          } catch (err) {
                                            setBannerError(api.extractApiErrorMessage(err));
                                          } finally {
                                            setSaving(false);
                                          }
                                        }}
                                        className="h-8 px-2 rounded-lg bg-black border border-white/15 text-[11px] text-neutral-200"
                                      >
                                        <option value="">Uncategorized</option>
                                        {categoriesList.map((c) => (
                                          <option key={c.id} value={c.id}>
                                            {c.name}
                                          </option>
                                        ))}
                                      </select>
                                    )}
                                      {onOpenPermissions && (
                                        <button
                                          type="button"
                                          aria-label={`Permissions for ${ch.name}`}
                                          title="Manage permissions"
                                          onClick={() => onOpenPermissions('channel', ch.id)}
                                          className="p-1.5 rounded-lg bg-black border border-white/15 text-neutral-300 hover:text-white cursor-pointer"
                                        >
                                          <Shield className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        disabled={saving}
                                        aria-label={`Duplicate ${ch.name}`}
                                        title="Duplicate channel"
                                        onClick={async () => {
                                          setSaving(true);
                                          setBannerError(null);
                                          try {
                                            const copy = await api.duplicateGroupChannel(
                                              effectiveGroup.id,
                                              ch.id
                                            );
                                            await notifySaved(`Duplicated as #${copy.name}.`);
                                          } catch (err) {
                                            setBannerError(api.extractApiErrorMessage(err));
                                          } finally {
                                            setSaving(false);
                                          }
                                        }}
                                        className="p-1.5 rounded-lg bg-black border border-white/15 text-neutral-300 hover:text-white cursor-pointer disabled:opacity-45"
                                      >
                                        <Copy className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`Edit ${ch.name}`}
                                        onClick={() => {
                                          setEditingChId(ch.id);
                                          setEditingChName(ch.name);
                                          setEditingChDesc(ch.description || '');
                                          setEditingChType(ch.channel_type);
                                          setEditingChCategoryId(ch.category_id || '');
                                          setEditingChPrivate(Boolean(ch.is_private));
                                          setEditingChReadonly(Boolean(ch.is_readonly));
                                          setEditingChSlowmode(ch.slowmode_seconds ?? 0);
                                          setEditingChAllowedRoles(
                                            Array.isArray(ch.allowed_roles) && ch.allowed_roles.length > 0
                                              ? ch.allowed_roles
                                              : ['owner', 'admin', 'moderator', 'staff', 'member']
                                          );
                                        }}
                                        className="p-1.5 rounded-lg bg-black border border-white/15 text-neutral-300 hover:text-white cursor-pointer"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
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
                                      className="p-1.5 rounded-lg bg-black border border-white/15 text-[#B3B3B3] hover:text-white disabled:opacity-35 cursor-pointer"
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
                                      className="p-1.5 rounded-lg bg-black border border-white/15 text-[#B3B3B3] hover:text-white disabled:opacity-35 cursor-pointer"
                                    >
                                      <ArrowDown className="w-3.5 h-3.5" />
                                    </button>
                                    {ch.slug !== 'general' &&
                                      (perms.manage_channels || perms.delete_channels) && (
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
                                          className="p-1.5 rounded-lg bg-white/10 text-neutral-300 hover:text-white cursor-pointer disabled:opacity-45"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* CUSTOMIZATION (Template, Expressions, Themes) */}
                {section === 'customization' && (
                  <div className="space-y-5">
                    <div>
                      <h3 className="font-display text-base font-bold text-white">
                        Server Customization
                      </h3>
                      <p className="text-xs text-[#B3B3B3]">
                        Manage server templates, theme preset, custom emoji, stickers, and icons.
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-[#111111] border border-white/12 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs text-neutral-400 mb-1">Server Template</label>
                          <select
                            value={serverTemplate}
                            disabled={!perms.manage_community && !perms.edit_group_info}
                            onChange={(e) => setServerTemplate(e.target.value)}
                            className="w-full min-h-[40px] px-3 rounded-xl bg-black border border-white/15 text-xs text-white"
                          >
                            <option value="tiktok">TikTok-style Community</option>
                            <option value="friends">Friends Group Chat</option>
                            <option value="gaming">Gaming Community</option>
                            <option value="private">Private Group</option>
                            <option value="public">Public Community</option>
                            <option value="custom">Custom Community</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs text-neutral-400 mb-1">Theme Preset</label>
                          <select
                            value={themePreset}
                            disabled={!perms.manage_community && !perms.edit_group_info}
                            onChange={(e) => setThemePreset(e.target.value)}
                            className="w-full min-h-[40px] px-3 rounded-xl bg-black border border-white/15 text-xs text-white"
                          >
                            <option value="monochrome">Monochrome Black</option>
                            <option value="obsidian">Obsidian Matte</option>
                            <option value="graphite">Graphite Minimal</option>
                            <option value="contrast">High Contrast B&W</option>
                          </select>
                        </div>
                      </div>
                      {(perms.manage_community || perms.edit_group_info) && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            void handlePatchSettings({
                              server_template: serverTemplate,
                              theme_preset: themePreset,
                            })
                          }
                          className="min-h-[40px] px-4 rounded-xl bg-white text-black text-xs font-semibold cursor-pointer"
                        >
                          Save Customization
                        </button>
                      )}
                    </div>

                    <div className="p-4 rounded-xl bg-[#111111] border border-white/12 space-y-3">
                      <p className="text-xs font-semibold text-white">
                        Expressions ({expressionsList.length})
                      </p>
                      {(perms.manage_community || perms.edit_group_info) && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <select
                            value={newExprKind}
                            onChange={(e) => setNewExprKind(e.target.value as 'emoji' | 'sticker' | 'icon')}
                            className="min-h-[38px] px-3 rounded-lg bg-black border border-white/15 text-xs text-white"
                          >
                            <option value="emoji">Emoji</option>
                            <option value="sticker">Sticker</option>
                            <option value="icon">Custom Icon</option>
                          </select>
                          <input
                            type="text"
                            value={newExprName}
                            onChange={(e) => setNewExprName(e.target.value)}
                            placeholder="Short name"
                            className="min-h-[38px] px-3 rounded-lg bg-black border border-white/15 text-xs text-white"
                          />
                          <input
                            type="url"
                            value={newExprUrl}
                            onChange={(e) => setNewExprUrl(e.target.value)}
                            placeholder="https://... image URL"
                            className="min-h-[38px] px-3 rounded-lg bg-black border border-white/15 text-xs text-white"
                          />
                        </div>
                      )}
                      {(perms.manage_community || perms.edit_group_info) && (
                        <button
                          type="button"
                          disabled={saving || !newExprName.trim() || !newExprUrl.trim()}
                          onClick={async () => {
                            setSaving(true);
                            try {
                              await api.createCommunityExpression(effectiveGroup.id, {
                                kind: newExprKind,
                                name: newExprName.trim(),
                                media_url: newExprUrl.trim(),
                              });
                              setNewExprName('');
                              setNewExprUrl('');
                              await notifySaved('Expression added.');
                            } catch (err) {
                              setBannerError(api.extractApiErrorMessage(err));
                            } finally {
                              setSaving(false);
                            }
                          }}
                          className="min-h-[38px] px-4 rounded-lg bg-white text-black text-xs font-semibold cursor-pointer disabled:opacity-45"
                        >
                          + Add Expression
                        </button>
                      )}
                      {expressionsList.length === 0 ? (
                        <p className="text-xs text-neutral-500">No custom expressions added yet.</p>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {expressionsList.map((expr) => (
                            <div
                              key={expr.id}
                              className="p-2 rounded-xl bg-black border border-white/12 flex items-center gap-2"
                            >
                              <img
                                src={expr.media_url}
                                alt={expr.name}
                                referrerPolicy="no-referrer"
                                className="w-8 h-8 rounded-lg object-cover shrink-0"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="text-[11px] font-semibold text-white truncate">{expr.name}</p>
                                <p className="text-[10px] text-neutral-500 uppercase">{expr.kind}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* SECURITY */}
                {section === 'security' && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-display text-base font-bold text-white">
                        Security & Join Protection
                      </h3>
                      <p className="text-xs text-[#B3B3B3]">
                        Protect your community from raids, spam accounts, and suspicious joins.
                      </p>
                    </div>
                    <div className="p-4 rounded-xl bg-[#111111] border border-white/12 space-y-3 text-xs">
                      <div>
                        <label className="block text-neutral-300 mb-1">Verification Level</label>
                        <select
                          value={securityVerification}
                          disabled={!perms.manage_security && !perms.manage_group_settings}
                          onChange={(e) =>
                            setSecurityVerification(e.target.value as 'none' | 'low' | 'medium' | 'high')
                          }
                          className="w-full min-h-[40px] px-3 rounded-xl bg-black border border-white/15 text-white"
                        >
                          <option value="none">None — Open instantly</option>
                          <option value="low">Low — Verified email required</option>
                          <option value="medium">Medium — Account older than 5 min</option>
                          <option value="high">High — Manual approval & strict checks</option>
                        </select>
                      </div>
                      <label className="flex items-center justify-between gap-3 cursor-pointer">
                        <div>
                          <p className="font-semibold text-white">Join Protection Mode</p>
                          <p className="text-neutral-400">Rate-limit sudden join spikes</p>
                        </div>
                        <input
                          type="checkbox"
                          checked={securityJoinProtection}
                          disabled={!perms.manage_security && !perms.manage_group_settings}
                          onChange={(e) => setSecurityJoinProtection(e.target.checked)}
                          className="w-4 h-4 accent-white"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-3 cursor-pointer">
                        <div>
                          <p className="font-semibold text-white">Suspicious Activity Alerts</p>
                          <p className="text-neutral-400">Flag repeat spam or unusual moderation events</p>
                        </div>
                        <input
                          type="checkbox"
                          checked={securitySuspiciousAlerts}
                          disabled={!perms.manage_security && !perms.manage_group_settings}
                          onChange={(e) => setSecuritySuspiciousAlerts(e.target.checked)}
                          className="w-4 h-4 accent-white"
                        />
                      </label>
                      {(perms.manage_security || perms.manage_group_settings) && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            void handlePatchSettings({
                              security_verification_level: securityVerification,
                              security_join_protection: securityJoinProtection,
                              security_suspicious_alerts: securitySuspiciousAlerts,
                            })
                          }
                          className="min-h-[40px] px-4 rounded-xl bg-white text-black font-semibold cursor-pointer"
                        >
                          Save Security Settings
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* COMMUNITY */}
                {section === 'community' && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-display text-base font-bold text-white">
                        Community Settings & Welcome Screen
                      </h3>
                      <p className="text-xs text-[#B3B3B3]">
                        Configure server tag, member rules, discovery, and onboarding message.
                      </p>
                    </div>
                    <div className="p-4 rounded-xl bg-[#111111] border border-white/12 space-y-3 text-xs">
                      <div>
                        <label className="block text-neutral-300 mb-1">Server Tag (max 8 chars)</label>
                        <input
                          type="text"
                          maxLength={8}
                          value={serverTag}
                          disabled={!perms.manage_community && !perms.edit_group_info}
                          onChange={(e) => setServerTag(e.target.value.toUpperCase())}
                          placeholder="e.g. FLICK"
                          className="w-full min-h-[40px] px-3 rounded-xl bg-black border border-white/15 text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-neutral-300 mb-1">Welcome Screen Message</label>
                        <textarea
                          rows={2}
                          maxLength={500}
                          value={welcomeMessage}
                          disabled={!perms.manage_community && !perms.manage_group_settings}
                          onChange={(e) => setWelcomeMessage(e.target.value)}
                          placeholder="Welcome to our community! Pick a channel to start chatting."
                          className="w-full p-3 rounded-xl bg-black border border-white/15 text-white resize-none"
                        />
                      </div>
                      <div>
                        <label className="block text-neutral-300 mb-1">Member Rules</label>
                        <textarea
                          rows={4}
                          maxLength={2000}
                          value={memberRules}
                          disabled={!perms.manage_community && !perms.manage_group_settings}
                          onChange={(e) => setMemberRules(e.target.value)}
                          placeholder="1. Be respectful\n2. No spam\n3. Stay on topic"
                          className="w-full p-3 rounded-xl bg-black border border-white/15 text-white resize-none"
                        />
                      </div>
                      {developerMode && (
                        <div className="p-3 rounded-xl bg-black border border-white/20 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[10px] uppercase tracking-wider text-neutral-400">Server ID</p>
                            <p className="font-mono text-white truncate">{effectiveGroup.id}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyText(effectiveGroup.id, 'server-id')}
                            className="h-9 px-3 rounded-lg bg-white text-black font-semibold text-xs cursor-pointer shrink-0"
                          >
                            {copiedCode === 'server-id' ? 'Copied' : 'Copy Server ID'}
                          </button>
                        </div>
                      )}
                      {(perms.manage_community || perms.manage_group_settings) && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            void handlePatchSettings({
                              server_tag: serverTag.trim() || null,
                              welcome_message: welcomeMessage.trim(),
                              member_rules: memberRules.trim(),
                            })
                          }
                          className="min-h-[40px] px-4 rounded-xl bg-white text-black font-semibold cursor-pointer"
                        >
                          Save Community Settings
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* 7. MODERATION & AUTOMOD */}
                {section === 'moderation' && (
                  <div className="space-y-5">
                    <div>
                      <h3 className="font-display text-base font-bold text-white">
                        Moderation & AutoMod
                      </h3>
                      <p className="text-xs text-[#B3B3B3]">
                        Configure AutoMod filters, banned accounts, mutes, and reported messages.
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-[#111111] border border-white/12 space-y-3 text-xs">
                      <label className="flex items-center justify-between gap-3 cursor-pointer">
                        <div>
                          <p className="font-semibold text-white">Enable AutoMod</p>
                          <p className="text-neutral-400">Automatically screen blocked words</p>
                        </div>
                        <input
                          type="checkbox"
                          checked={automodEnabled}
                          disabled={!perms.manage_automod && !perms.manage_group_settings}
                          onChange={(e) => setAutomodEnabled(e.target.checked)}
                          className="w-4 h-4 accent-white"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-3 cursor-pointer">
                        <div>
                          <p className="font-semibold text-white">Anti-Spam Protection</p>
                          <p className="text-neutral-400">Throttle repeated rapid messages</p>
                        </div>
                        <input
                          type="checkbox"
                          checked={automodAntiSpam}
                          disabled={!perms.manage_automod && !perms.manage_group_settings}
                          onChange={(e) => setAutomodAntiSpam(e.target.checked)}
                          className="w-4 h-4 accent-white"
                        />
                      </label>
                      <div>
                        <label className="block text-neutral-300 mb-1">Blocked Words (comma separated)</label>
                        <input
                          type="text"
                          value={automodBlockedWordsInput}
                          disabled={!perms.manage_automod && !perms.manage_group_settings}
                          onChange={(e) => setAutomodBlockedWordsInput(e.target.value)}
                          placeholder="spam, scam, phishing"
                          className="w-full min-h-[38px] px-3 rounded-lg bg-black border border-white/15 text-white"
                        />
                      </div>
                      {(perms.manage_automod || perms.manage_group_settings) && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            void handlePatchSettings({
                              automod_enabled: automodEnabled,
                              automod_anti_spam: automodAntiSpam,
                              automod_blocked_words: automodBlockedWordsInput
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            })
                          }
                          className="min-h-[38px] px-4 rounded-lg bg-white text-black font-semibold cursor-pointer"
                        >
                          Save AutoMod
                        </button>
                      )}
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
                                className="px-3 py-1.5 rounded-lg bg-white hover:bg-neutral-200 text-black text-xs font-semibold cursor-pointer disabled:opacity-45"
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
                                ? 'bg-white border-white text-black'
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
                            className="w-4 h-4 accent-white"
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
                          className="min-h-[40px] px-4 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold cursor-pointer"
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
                          className="w-4 h-4 accent-white disabled:cursor-not-allowed"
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
                          className="w-4 h-4 accent-white disabled:cursor-not-allowed"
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
                          className="w-4 h-4 accent-white disabled:cursor-not-allowed"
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
                          className="w-4 h-4 accent-white disabled:cursor-not-allowed"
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
                        className="min-h-[42px] px-5 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold cursor-pointer disabled:opacity-50"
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
                        className="min-h-[36px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-white focus:outline-none focus:border-white/30"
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
                                <span className="text-white">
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
                      <h3 className="font-display text-base font-bold text-white">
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
                        className="min-h-[40px] px-4 rounded-xl bg-black border border-white/25 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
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
                              className="min-h-[40px] px-4 rounded-xl bg-white text-black text-xs font-bold cursor-pointer disabled:opacity-45"
                            >
                              Transfer Ownership
                            </button>
                          </div>
                        </div>

                        <div className="p-4 rounded-xl bg-white/10 border border-white/25 space-y-3">
                          <p className="text-xs font-bold text-white">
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
                              className="flex-1 min-w-[180px] min-h-[40px] px-3 rounded-xl bg-black border border-white/25 text-xs text-white focus:outline-none focus:border-white/25"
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
                              className="min-h-[40px] px-4 rounded-xl bg-white text-black text-xs font-bold cursor-pointer disabled:opacity-40"
                            >
                              Delete Group
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* INTEGRATIONS */}
                {section === 'integrations' && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-display text-lg font-bold text-white">Integrations</h3>
                      <p className="text-xs text-neutral-400 mt-0.5">
                        Built-in commands, invite links, and voice integration for this community.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#121215] divide-y divide-white/[0.07] overflow-hidden">
                      {[
                        { cmd: '/help', desc: 'List available community commands' },
                        { cmd: '/invite', desc: 'Share the active invite link' },
                        { cmd: '/poll Question | A | B', desc: 'Create an interactive poll' },
                        { cmd: '/announce', desc: 'Publish an official announcement' },
                        { cmd: '/rules', desc: 'Show community member rules' },
                        { cmd: '/slowmode 15', desc: 'Apply slowmode in seconds' },
                      ].map((item) => (
                        <div key={item.cmd} className="px-4 py-3.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-mono font-semibold text-white truncate">{item.cmd}</p>
                            <p className="text-xs text-neutral-400 mt-0.5">{item.desc}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyText(item.cmd, item.cmd)}
                            className="h-8 px-3 rounded-full bg-white/10 hover:bg-white hover:text-black text-white text-xs font-medium cursor-pointer transition-colors shrink-0"
                          >
                            {copiedCode === item.cmd ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* SERVER TAG */}
                {section === 'server_tag' && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-display text-lg font-bold text-white">Server Tag</h3>
                      <p className="text-xs text-neutral-400 mt-0.5">
                        Short uppercase badge displayed beside your community name.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#121215] p-5 space-y-4">
                      <div className="flex items-center gap-3 p-3.5 rounded-[16px] bg-black/50">
                        <span className="text-sm font-semibold text-white">{effectiveGroup.name}</span>
                        {serverTag.trim() && (
                          <span className="px-2 py-0.5 rounded-md bg-white/15 text-[10px] font-bold tracking-wider text-white">
                            {serverTag.trim().toUpperCase()}
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        maxLength={8}
                        value={serverTag}
                        disabled={!canEditCommunity}
                        onChange={(e) => setServerTag(e.target.value.toUpperCase())}
                        placeholder="e.g. FLICK"
                        className="w-full h-11 px-4 rounded-[14px] bg-[#1B1B20] text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-white/40"
                      />
                      {canEditCommunity && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handlePatchSettings({ server_tag: serverTag.trim() || null }, 'Server tag updated.')}
                          className="h-11 px-5 rounded-full bg-white text-black text-sm font-semibold hover:bg-neutral-200 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {saving ? 'Saving...' : 'Save Server Tag'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* SERVER TEMPLATE */}
                {section === 'server_template' && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-display text-lg font-bold text-white">Server Template</h3>
                      <p className="text-xs text-neutral-400 mt-0.5">
                        Define the structure and visual preset used for this community.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#121215] p-5 space-y-4">
                      <div>
                        <label className="block text-xs text-neutral-400 mb-1.5">Community Template</label>
                        <select
                          value={serverTemplate}
                          disabled={!canEditCommunity}
                          onChange={(e) => setServerTemplate(e.target.value)}
                          className="w-full h-11 px-4 rounded-[14px] bg-[#1B1B20] text-sm text-white"
                        >
                          <option value="tiktok">TikTok-style Community</option>
                          <option value="friends">Friends Group Chat</option>
                          <option value="gaming">Gaming Community</option>
                          <option value="private">Private Group</option>
                          <option value="public">Public Community</option>
                          <option value="custom">Custom Community</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-neutral-400 mb-1.5">Theme Preset</label>
                        <select
                          value={themePreset}
                          disabled={!canEditCommunity}
                          onChange={(e) => setThemePreset(e.target.value)}
                          className="w-full h-11 px-4 rounded-[14px] bg-[#1B1B20] text-sm text-white"
                        >
                          <option value="monochrome">Monochrome Black</option>
                          <option value="obsidian">Obsidian Matte</option>
                          <option value="graphite">Graphite Minimal</option>
                          <option value="contrast">High Contrast B&amp;W</option>
                        </select>
                      </div>
                      {canEditCommunity && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            void handlePatchSettings(
                              { server_template: serverTemplate, theme_preset: themePreset },
                              'Server template updated.'
                            )
                          }
                          className="h-11 px-5 rounded-full bg-white text-black text-sm font-semibold hover:bg-neutral-200 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {saving ? 'Saving...' : 'Save Template'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* EMOJI & STICKERS */}
                {(section === 'emoji' || section === 'stickers') && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-display text-lg font-bold text-white">
                        {section === 'emoji' ? 'Custom Emoji' : 'Custom Stickers'}
                      </h3>
                      <p className="text-xs text-neutral-400 mt-0.5">
                        Manage custom {section === 'emoji' ? 'emojis' : 'stickers'} available in this community.
                      </p>
                    </div>
                    {(isOwner || perms.manage_community || perms.edit_group_info) && (
                      <div className="rounded-[20px] bg-[#121215] p-4 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input
                            type="text"
                            value={newExprName}
                            onChange={(e) => setNewExprName(e.target.value)}
                            placeholder={section === 'emoji' ? 'Emoji name' : 'Sticker name'}
                            className="h-10 px-3.5 rounded-[14px] bg-[#1B1B20] text-sm text-white placeholder:text-neutral-500"
                          />
                          <input
                            type="url"
                            value={newExprUrl}
                            onChange={(e) => setNewExprUrl(e.target.value)}
                            placeholder="https://... image URL"
                            className="h-10 px-3.5 rounded-[14px] bg-[#1B1B20] text-sm text-white placeholder:text-neutral-500"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={saving || !newExprName.trim() || !newExprUrl.trim()}
                          onClick={async () => {
                            setSaving(true);
                            setBannerError(null);
                            try {
                              await api.createCommunityExpression(effectiveGroup.id, {
                                kind: section === 'emoji' ? 'emoji' : 'sticker',
                                name: newExprName.trim(),
                                media_url: newExprUrl.trim(),
                              });
                              setNewExprName('');
                              setNewExprUrl('');
                              await notifySaved(section === 'emoji' ? 'Emoji added.' : 'Sticker added.');
                            } catch (err) {
                              setBannerError(api.extractApiErrorMessage(err));
                            } finally {
                              setSaving(false);
                            }
                          }}
                          className="h-10 px-4 rounded-full bg-white text-black text-xs font-semibold cursor-pointer disabled:opacity-45"
                        >
                          + Add {section === 'emoji' ? 'Emoji' : 'Sticker'}
                        </button>
                      </div>
                    )}
                    <div className="rounded-[20px] bg-[#121215] p-4">
                      {expressionsList.filter((e) => e.kind === (section === 'emoji' ? 'emoji' : 'sticker')).length === 0 ? (
                        <p className="text-xs text-neutral-400 text-center py-4">
                          No custom {section === 'emoji' ? 'emojis' : 'stickers'} uploaded yet.
                        </p>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          {expressionsList
                            .filter((e) => e.kind === (section === 'emoji' ? 'emoji' : 'sticker'))
                            .map((expr) => (
                              <div
                                key={expr.id}
                                className="p-2.5 rounded-[16px] bg-[#1B1B20] flex items-center gap-2.5"
                              >
                                <img
                                  src={expr.media_url}
                                  alt={expr.name}
                                  referrerPolicy="no-referrer"
                                  className="w-9 h-9 rounded-lg object-cover shrink-0"
                                />
                                <p className="text-xs font-medium text-white truncate flex-1">{expr.name}</p>
                                {(isOwner || perms.manage_community) && (
                                  <button
                                    type="button"
                                    aria-label={`Delete ${expr.name}`}
                                    onClick={async () => {
                                      setSaving(true);
                                      try {
                                        await api.deleteCommunityExpression(effectiveGroup.id, expr.id);
                                        await notifySaved('Expression removed.');
                                      } catch (err) {
                                        setBannerError(api.extractApiErrorMessage(err));
                                      } finally {
                                        setSaving(false);
                                      }
                                    }}
                                    className="text-neutral-400 hover:text-white cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* AUTOMOD */}
                {section === 'automod' && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-display text-lg font-bold text-white">AutoMod</h3>
                      <p className="text-xs text-neutral-400 mt-0.5">
                        Automatically filter spam, scams, and blocked terms before they disrupt chat.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#121215] divide-y divide-white/[0.07] overflow-hidden">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={automodEnabled}
                        disabled={!canManageAutoMod}
                        onClick={() => setAutomodEnabled((v) => !v)}
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer disabled:opacity-50"
                      >
                        <div>
                          <p className="text-[15px] font-medium text-white">Enable AutoMod</p>
                          <p className="text-xs text-neutral-400">Screen messages for blocked words</p>
                        </div>
                        <span className={`w-12 h-7 rounded-full p-0.5 flex items-center transition-colors ${automodEnabled ? 'bg-white justify-end' : 'bg-[#2C2C33] justify-start'}`}>
                          <span className={`w-6 h-6 rounded-full ${automodEnabled ? 'bg-black' : 'bg-neutral-400'}`} />
                        </span>
                      </button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={automodAntiSpam}
                        disabled={!canManageAutoMod}
                        onClick={() => setAutomodAntiSpam((v) => !v)}
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer disabled:opacity-50"
                      >
                        <div>
                          <p className="text-[15px] font-medium text-white">Anti-Spam Protection</p>
                          <p className="text-xs text-neutral-400">Throttle repeated rapid messages</p>
                        </div>
                        <span className={`w-12 h-7 rounded-full p-0.5 flex items-center transition-colors ${automodAntiSpam ? 'bg-white justify-end' : 'bg-[#2C2C33] justify-start'}`}>
                          <span className={`w-6 h-6 rounded-full ${automodAntiSpam ? 'bg-black' : 'bg-neutral-400'}`} />
                        </span>
                      </button>
                      <div className="p-4 space-y-3">
                        <label className="block text-xs text-neutral-400">Blocked Words (comma separated)</label>
                        <input
                          type="text"
                          value={automodBlockedWordsInput}
                          disabled={!canManageAutoMod}
                          onChange={(e) => setAutomodBlockedWordsInput(e.target.value)}
                          placeholder="spam, scam, phishing"
                          className="w-full h-11 px-4 rounded-[14px] bg-[#1B1B20] text-sm text-white placeholder:text-neutral-500"
                        />
                        {canManageAutoMod && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() =>
                              void handlePatchSettings(
                                {
                                  automod_enabled: automodEnabled,
                                  automod_anti_spam: automodAntiSpam,
                                  automod_blocked_words: automodBlockedWordsInput
                                    .split(',')
                                    .map((s) => s.trim())
                                    .filter(Boolean),
                                },
                                'AutoMod settings saved.'
                              )
                            }
                            className="h-10 px-5 rounded-full bg-white text-black text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {saving ? 'Saving...' : 'Save AutoMod'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* BANS */}
                {section === 'bans' && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-display text-lg font-bold text-white">
                        Bans ({bansList.length})
                      </h3>
                      <p className="text-xs text-neutral-400 mt-0.5">
                        Review accounts currently banned from joining this community.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#121215] divide-y divide-white/[0.07] overflow-hidden">
                      {bansList.length === 0 ? (
                        <p className="px-4 py-6 text-xs text-neutral-400 text-center">
                          No banned users in this community.
                        </p>
                      ) : (
                        bansList.map((ban) => (
                          <div key={ban.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-white truncate">
                                {ban.profile?.display_name || ban.user_id}
                              </p>
                              <p className="text-xs text-neutral-400 truncate mt-0.5">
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
                                className="h-9 px-3.5 rounded-full bg-white/10 hover:bg-white hover:text-black text-white text-xs font-semibold cursor-pointer transition-colors"
                              >
                                Unban
                              </button>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {/* COMMUNITY RULES */}
                {section === 'community_rules' && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-display text-lg font-bold text-white">Community Rules</h3>
                      <p className="text-xs text-neutral-400 mt-0.5">
                        Guidelines displayed when members run /rules or join the community.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#121215] p-5 space-y-4">
                      <textarea
                        rows={6}
                        maxLength={2000}
                        value={memberRules}
                        disabled={!canEditCommunity}
                        onChange={(e) => setMemberRules(e.target.value)}
                        placeholder={'1. Be respectful\n2. No spam\n3. Stay on topic'}
                        className="w-full p-4 rounded-[16px] bg-[#1B1B20] text-sm text-white placeholder:text-neutral-500 resize-none"
                      />
                      {canEditCommunity && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handlePatchSettings({ member_rules: memberRules.trim() }, 'Community rules saved.')}
                          className="h-11 px-5 rounded-full bg-white text-black text-sm font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {saving ? 'Saving...' : 'Save Rules'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* WELCOME SCREEN */}
                {section === 'welcome_screen' && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-display text-lg font-bold text-white">Welcome Screen</h3>
                      <p className="text-xs text-neutral-400 mt-0.5">
                        Greeting message shown to new members arriving in your community.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#121215] p-5 space-y-4">
                      <textarea
                        rows={4}
                        maxLength={500}
                        value={welcomeMessage}
                        disabled={!canEditCommunity}
                        onChange={(e) => setWelcomeMessage(e.target.value)}
                        placeholder="Welcome to our community! Pick a channel to start chatting."
                        className="w-full p-4 rounded-[16px] bg-[#1B1B20] text-sm text-white placeholder:text-neutral-500 resize-none"
                      />
                      {canEditCommunity && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handlePatchSettings({ welcome_message: welcomeMessage.trim() }, 'Welcome screen saved.')}
                          className="h-11 px-5 rounded-full bg-white text-black text-sm font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {saving ? 'Saving...' : 'Save Welcome Screen'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* DISCOVERY */}
                {section === 'discovery' && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-display text-lg font-bold text-white">Discovery</h3>
                      <p className="text-xs text-neutral-400 mt-0.5">
                        Control whether players can find and request to join this community.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#121215] divide-y divide-white/[0.07] overflow-hidden">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isPublic}
                        disabled={!canEditCommunity}
                        onClick={() => setIsPublic((v) => !v)}
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer disabled:opacity-50"
                      >
                        <div>
                          <p className="text-[15px] font-medium text-white">Public Community</p>
                          <p className="text-xs text-neutral-400">Allow open joining via invite or search</p>
                        </div>
                        <span className={`w-12 h-7 rounded-full p-0.5 flex items-center transition-colors ${isPublic ? 'bg-white justify-end' : 'bg-[#2C2C33] justify-start'}`}>
                          <span className={`w-6 h-6 rounded-full ${isPublic ? 'bg-black' : 'bg-neutral-400'}`} />
                        </span>
                      </button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={discoverable}
                        disabled={!canEditCommunity}
                        onClick={() => setDiscoverable((v) => !v)}
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer disabled:opacity-50"
                      >
                        <div>
                          <p className="text-[15px] font-medium text-white">Show in Discovery</p>
                          <p className="text-xs text-neutral-400">List this community in the Discover tab</p>
                        </div>
                        <span className={`w-12 h-7 rounded-full p-0.5 flex items-center transition-colors ${discoverable ? 'bg-white justify-end' : 'bg-[#2C2C33] justify-start'}`}>
                          <span className={`w-6 h-6 rounded-full ${discoverable ? 'bg-black' : 'bg-neutral-400'}`} />
                        </span>
                      </button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={requireApproval}
                        disabled={!canEditCommunity}
                        onClick={() => setRequireApproval((v) => !v)}
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer disabled:opacity-50"
                      >
                        <div>
                          <p className="text-[15px] font-medium text-white">Require Join Approval</p>
                          <p className="text-xs text-neutral-400">Staff review new join requests</p>
                        </div>
                        <span className={`w-12 h-7 rounded-full p-0.5 flex items-center transition-colors ${requireApproval ? 'bg-white justify-end' : 'bg-[#2C2C33] justify-start'}`}>
                          <span className={`w-6 h-6 rounded-full ${requireApproval ? 'bg-black' : 'bg-neutral-400'}`} />
                        </span>
                      </button>
                      <div className="p-4 space-y-3">
                        <label className="block text-xs text-neutral-400">Discovery Category</label>
                        <select
                          value={category}
                          disabled={!canEditCommunity}
                          onChange={(e) => setCategory(e.target.value)}
                          className="w-full h-11 px-4 rounded-[14px] bg-[#1B1B20] text-sm text-white"
                        >
                          {GROUP_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>{cat}</option>
                          ))}
                        </select>
                        {canEditCommunity && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() =>
                              void handlePatchSettings(
                                {
                                  is_public: isPublic,
                                  discoverable,
                                  require_approval: requireApproval,
                                  privacy_level: requireApproval ? 'approval' : isPublic ? 'open' : 'invite_only',
                                  category,
                                },
                                'Discovery settings saved.'
                              )
                            }
                            className="h-10 px-5 rounded-full bg-white text-black text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {saving ? 'Saving...' : 'Save Discovery'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
      {roleWizardOpen && effectiveGroup && (
        <RoleCreationWizard
          open={roleWizardOpen}
          onClose={() => setRoleWizardOpen(false)}
          onSubmit={async (payload) => {
            const created = await api.createCustomGroupRole(effectiveGroup.id, payload);
            setSelectedRoleId(created.id);
            await notifySaved(`Created role "${created.name}".`);
          }}
        />
      )}
    </AnimatePresence>
  );
};
