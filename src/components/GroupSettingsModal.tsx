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
  Zap,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { CompactHexColorPicker } from './CompactHexColorPicker';
import { PermissionsEditor } from './PermissionsEditor';
import { RoleCreationWizard } from './RoleCreationWizard';
import {
  computeRealRoleMemberCounts,
  formatRoleDisplayName,
  isEveryoneRole,
  isValidHexColor,
  normalizeHexColor,
} from '../lib/rolePermissions';
import { dedupeById, dedupeByKey } from '../lib/dedupe';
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
  | 'permissions'
  | 'members'
  | 'invites'
  | 'boost'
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
  const [newRoleColorPickerOpen, setNewRoleColorPickerOpen] = useState(false);
  const [editRoleName, setEditRoleName] = useState('');
  const [editRoleColor, setEditRoleColor] = useState('#FFFFFF');
  const [editRolePerms, setEditRolePerms] = useState<Partial<GroupPermissions>>({});
  const [editRoleDirty, setEditRoleDirty] = useState(false);
  const [editRoleColorPickerOpen, setEditRoleColorPickerOpen] = useState(false);
  const [reorderingRoles, setReorderingRoles] = useState(false);
  const [roleWizardOpen, setRoleWizardOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [boostingServer, setBoostingServer] = useState(false);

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
  const members = useMemo(
    () => dedupeByKey(effectiveGroup?.members ?? [], (m) => m.user_id),
    [effectiveGroup?.members]
  );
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
    view_channels: true,
    change_nicknames: isOwner || myRole === 'admin' || myRole === 'moderator',
    send_messages: true,
    read_messages: true,
    edit_messages: true,
    attach_files: true,
    embed_links: true,
    add_reactions: true,
    use_emojis: true,
    connect_voice: true,
    speak_voice: true,
    voice_mute_members: isOwner || myRole === 'admin' || myRole === 'moderator',
    voice_deafen_members: isOwner || myRole === 'admin' || myRole === 'moderator',
    voice_move_members: isOwner || myRole === 'admin' || myRole === 'moderator',
    administrator: isOwner,
    manage_webhooks: isOwner || myRole === 'admin',
    mention_everyone: isOwner || myRole === 'admin' || myRole === 'moderator' || myRole === 'staff',
  };

  const rolesList = useMemo(() => {
    const raw = dedupeById(workspace?.roles ?? []);
    return [...raw].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  }, [workspace?.roles]);
  const roleMemberCounts = useMemo(
    () => computeRealRoleMemberCounts(rolesList, members),
    [rolesList, members]
  );
  const selectedRole: GroupRoleDef | null =
    rolesList.find((r) => r.id === selectedRoleId) ?? rolesList[0] ?? null;

  useEffect(() => {
    if (!selectedRole) return;
    setEditRoleName(formatRoleDisplayName(selectedRole));
    setEditRoleColor(normalizeHexColor(selectedRole.color || '#FFFFFF', '#FFFFFF'));
    setEditRolePerms({ ...(selectedRole.permissions ?? {}) });
    setEditRoleDirty(false);
  }, [selectedRole?.id, selectedRole?.name, selectedRole?.color, selectedRole?.updated_at]);

  const categoriesList = dedupeById(workspace?.categories ?? effectiveGroup?.categories ?? []);
  const channelsList = dedupeById(workspace?.channels ?? effectiveGroup?.channels ?? []);
  const expressionsList = dedupeById(workspace?.expressions ?? []);
  const invitesList = dedupeById(workspace?.invites ?? []);
  const bansList = dedupeById(workspace?.bans ?? []);
  const joinRequests = dedupeById(workspace?.joinRequests ?? []);
  const pendingJoinRequests = joinRequests.filter((jr) => jr.status === 'pending');
  const reportsList = dedupeById(workspace?.reports ?? []);
  const auditLogs = dedupeById(workspace?.auditLogs ?? []);

  const memberIds = new Set(members.map((m) => m.user_id));
  const invitableFriends = dedupeByKey(
    friends.filter((f) => f.status === 'accepted' && f.peer && !memberIds.has(f.peer.id)),
    (f) => f.peer!.id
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
          badge: rolesList.length || undefined,
          visible: canManageRolesPerm,
        },
        {
          id: 'permissions',
          label: 'Permissions',
          icon: <Shield className="w-5 h-5" />,
          visible: canManageRolesPerm || isOwner,
        },
        {
          id: 'invites',
          label: 'Invites',
          icon: <Link2 className="w-5 h-5" />,
          badge: pendingJoinRequests.length || undefined,
          visible: isOwner || perms.invite_members || perms.manage_invites || isModOrAbove,
        },
        {
          id: 'boost',
          label: 'Boost',
          icon: <Zap className="w-5 h-5" />,
          badge: effectiveGroup?.boost_level || undefined,
          visible: true,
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
    permissions: 'Permissions',
    members: 'Members',
    invites: 'Invites',
    boost: 'Boost',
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
            <h3 className="px-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[#A0A0A0]">
              {grp.title}
            </h3>
            <div className="rounded-[20px] bg-[#151515] divide-y divide-[#303030] overflow-hidden">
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
          className="fixed inset-0 z-50 bg-[#000000] flex flex-col overflow-hidden"
        >
          <motion.div
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 18 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 18 }}
            transition={{ duration: reducedMotion ? 0 : 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="w-full h-full flex flex-col bg-[#000000] overflow-hidden"
          >
            {/* Dedicated Full-Screen Server Settings Header */}
            <header className="px-4 sm:px-6 pt-3 pb-3.5 border-b border-[#303030] bg-[#000000] shrink-0">
              <div className="relative flex items-center justify-center min-h-[42px]">
                {mobileMenuOpen ? (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close group settings"
                    className="absolute left-0 min-h-[40px] min-w-[40px] rounded-full bg-[#151515] text-neutral-200 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(true)}
                    aria-label="Back to Server Settings"
                    className="lg:hidden absolute left-0 min-h-[40px] min-w-[40px] rounded-full bg-[#151515] text-neutral-200 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                )}

                {!mobileMenuOpen && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close group settings"
                    className="hidden lg:flex absolute left-0 min-h-[40px] min-w-[40px] rounded-full bg-[#151515] text-neutral-200 hover:text-white items-center justify-center cursor-pointer transition-colors"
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
                    className="lg:hidden absolute right-0 min-h-[40px] min-w-[40px] rounded-full bg-[#151515] text-neutral-200 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Community Logo & Name Underneath Centered Title */}
              <div className="mt-2.5 flex flex-col items-center justify-center gap-1.5">
                <div className="w-12 h-12 rounded-[16px] bg-[#1E1E1E] overflow-hidden flex items-center justify-center text-lg font-bold text-white">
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
                } lg:w-80 xl:w-[340px] shrink-0 lg:border-r border-[#303030] bg-[#000000] overflow-y-auto px-4 py-5`}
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
                  <div className="p-4 rounded-[20px] bg-[#151515] border border-white/30 text-xs text-white space-y-1.5">
                    <p className="font-semibold text-white">
                      Database Migration 029 Required to Unlock Community Features
                    </p>
                    <p className="text-[#A0A0A0] leading-relaxed">
                      Run the single all-in-one file{' '}
                      <code className="text-white">supabase/migrations/029_complete_community_rebuild.sql</code>{' '}
                      in your Supabase SQL Editor to create all 14 community tables (channels, categories, roles, permissions, emoji, stickers, invites, moderation, events, and boosts).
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
                    <div className="h-20 rounded-2xl fc-skeleton border border-[#303030]" />
                    <div className="h-32 rounded-2xl fc-skeleton border border-[#303030]" />
                  </div>
                )}

                {/* 1. OVERVIEW & DASHBOARD */}
                {section === 'overview' && (
                  <div className="space-y-5">
                    <div>
                      <h3 className="font-display text-base font-bold text-white">
                        Group Dashboard
                      </h3>
                      <p className="text-xs text-[#A0A0A0] mt-0.5">
                        Created {new Date(effectiveGroup.created_at).toLocaleDateString()} · Category: {effectiveGroup.category || 'Gaming'}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="p-3.5 rounded-xl bg-[#151515] border border-[#303030]">
                        <p className="text-[11px] text-[#A0A0A0]">Members Online</p>
                        <p className="mt-1 font-display text-xl font-bold font-mono-tabular text-white">
                          {stats.onlineMembers}
                          <span className="text-xs text-[#777777] font-normal"> / {stats.totalMembers}</span>
                        </p>
                      </div>
                      <div className="p-3.5 rounded-xl bg-[#151515] border border-[#303030]">
                        <p className="text-[11px] text-[#A0A0A0]">Messages (24h)</p>
                        <p className="mt-1 font-display text-xl font-bold font-mono-tabular text-white">
                          {stats.messagesLast24h}
                          <span className="text-xs text-[#777777] font-normal"> / {stats.totalMessages}</span>
                        </p>
                      </div>
                      <div className="p-3.5 rounded-xl bg-[#151515] border border-[#303030]">
                        <p className="text-[11px] text-[#A0A0A0]">Channels</p>
                        <p className="mt-1 font-display text-xl font-bold font-mono-tabular text-white">
                          {stats.channelCount}
                        </p>
                      </div>
                      <div className="p-3.5 rounded-xl bg-[#151515] border border-[#303030]">
                        <p className="text-[11px] text-[#A0A0A0]">Pending Alerts</p>
                        <p className="mt-1 font-display text-xl font-bold font-mono-tabular text-white">
                          {stats.pendingJoinRequests + stats.openReportsCount}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-5 pt-2 border-t border-[#303030]">
                      {/* Server Name */}
                      <div className="space-y-1.5">
                        <label className="block text-xs font-semibold text-[#A0A0A0] px-1">
                          Server Name
                        </label>
                        <input
                          type="text"
                          value={name}
                          disabled={!perms.edit_group_info}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Server name"
                          className="w-full min-h-[46px] px-4 rounded-[18px] bg-[#151515] border border-[#303030] text-sm font-medium text-white focus:outline-none focus:border-white/40 disabled:opacity-60"
                        />
                      </div>

                      {/* Inactive Settings */}
                      <div className="space-y-2">
                        <div className="px-1">
                          <h4 className="text-xs font-semibold text-white">Inactive Settings</h4>
                          <p className="text-[11px] text-[#A0A0A0] mt-0.5 leading-relaxed">
                            Automatically move members to this channel and mute them when they have been idle for longer than the inactive timeout.
                          </p>
                        </div>
                        <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                          <label className="px-4 py-3.5 flex items-center justify-between gap-3">
                            <span className="text-sm font-medium text-white shrink-0">
                              Inactive Channel
                            </span>
                            <span className="flex items-center gap-1 min-w-0">
                              <select
                                aria-label="Inactive Channel"
                                value={inactiveChannelId}
                                disabled={!perms.manage_group_settings && !perms.edit_group_info}
                                onChange={(e) => setInactiveChannelId(e.target.value)}
                                className="appearance-none bg-transparent text-xs font-medium text-[#A0A0A0] text-right focus:outline-none cursor-pointer disabled:opacity-60 max-w-[170px] truncate"
                              >
                                <option value="" className="bg-[#151515] text-white">No Inactive Channel</option>
                                {channelsList
                                  .filter((c) => c.channel_type === 'voice')
                                  .map((ch) => (
                                    <option key={ch.id} value={ch.id} className="bg-[#151515] text-white">
                                      {ch.name}
                                    </option>
                                  ))}
                              </select>
                              <ChevronRight className="w-4 h-4 text-[#A0A0A0] shrink-0 pointer-events-none" />
                            </span>
                          </label>
                          <label className="px-4 py-3.5 flex items-center justify-between gap-3">
                            <span className="text-sm font-medium text-white shrink-0">
                              Inactive Timeout
                            </span>
                            <span className="flex items-center gap-1">
                              <select
                                aria-label="Inactive Timeout"
                                value={inactiveTimeoutSeconds}
                                disabled={!perms.manage_group_settings && !perms.edit_group_info}
                                onChange={(e) => setInactiveTimeoutSeconds(Number(e.target.value))}
                                className="appearance-none bg-transparent text-xs font-medium text-[#A0A0A0] text-right focus:outline-none cursor-pointer disabled:opacity-60"
                              >
                                <option value={60} className="bg-[#151515] text-white">1 minute</option>
                                <option value={300} className="bg-[#151515] text-white">5 minutes</option>
                                <option value={900} className="bg-[#151515] text-white">15 minutes</option>
                                <option value={1800} className="bg-[#151515] text-white">30 minutes</option>
                                <option value={3600} className="bg-[#151515] text-white">1 hour</option>
                              </select>
                              <ChevronRight className="w-4 h-4 text-[#A0A0A0] shrink-0 pointer-events-none" />
                            </span>
                          </label>
                        </div>
                      </div>

                      {/* System Messages Settings */}
                      <div className="space-y-2">
                        <div className="px-1">
                          <h4 className="text-xs font-semibold text-white">System Messages Settings</h4>
                          <p className="text-[11px] text-[#A0A0A0] mt-0.5 leading-relaxed">
                            This is the channel we send system event messages to. These can be turned off at any time.
                          </p>
                        </div>
                        <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                          <label className="px-4 py-3.5 flex items-center justify-between gap-3">
                            <span className="text-sm font-medium text-white shrink-0">Channel</span>
                            <span className="flex items-center gap-1 min-w-0">
                              <select
                                aria-label="System Message Channel"
                                value={systemChannelId}
                                disabled={!perms.manage_group_settings && !perms.edit_group_info}
                                onChange={(e) => setSystemChannelId(e.target.value)}
                                className="appearance-none bg-transparent text-xs font-medium text-[#A0A0A0] text-right focus:outline-none cursor-pointer disabled:opacity-60 max-w-[170px] truncate"
                              >
                                <option value="" className="bg-[#151515] text-white">No System Messages</option>
                                {channelsList
                                  .filter((c) => c.channel_type !== 'voice')
                                  .map((ch) => (
                                    <option key={ch.id} value={ch.id} className="bg-[#151515] text-white">
                                      #{ch.name}
                                    </option>
                                  ))}
                              </select>
                              <ChevronRight className="w-4 h-4 text-[#A0A0A0] shrink-0 pointer-events-none" />
                            </span>
                          </label>
                          {[
                            {
                              label: 'Welcome Messages',
                              desc: 'Send a random welcome message when someone joins this server.',
                              value: systemWelcomeMessages,
                              set: setSystemWelcomeMessages,
                            },
                            {
                              label: 'Welcome Sticker Prompts',
                              desc: 'Prompt members to reply to welcome messages with a sticker.',
                              value: systemWelcomeStickers,
                              set: setSystemWelcomeStickers,
                            },
                            {
                              label: 'Boost Messages',
                              desc: 'Send a message when someone boosts this server.',
                              value: systemBoostMessages,
                              set: setSystemBoostMessages,
                            },
                            {
                              label: 'Helpful Setup Tips',
                              desc: 'Send helpful tips for server setup.',
                              value: systemSetupTips,
                              set: setSystemSetupTips,
                            },
                          ].map((row) => (
                            <button
                              key={row.label}
                              type="button"
                              role="switch"
                              aria-label={row.label}
                              aria-checked={row.value}
                              disabled={!perms.manage_group_settings && !perms.edit_group_info}
                              onClick={() => row.set((v) => !v)}
                              className="w-full px-4 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-[#1E1E1E] transition-colors cursor-pointer disabled:opacity-60"
                            >
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-white leading-snug">{row.desc}</div>
                                <div className="text-[11px] text-[#A0A0A0] mt-0.5">{row.label}</div>
                              </div>
                              <span
                                className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition ${
                                  row.value ? 'bg-white justify-end' : 'bg-[#1E1E1E] border border-[#303030] justify-start'
                                }`}
                              >
                                <span
                                  className={`w-5 h-5 rounded-full ${
                                    row.value ? 'bg-black' : 'bg-[#A0A0A0]'
                                  }`}
                                />
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Default Notification Settings — single grouped rounded card, pure B&W */}
                      <div className="space-y-2">
                        <div className="px-1">
                          <h4 className="text-xs font-semibold text-white">Default Notification Settings</h4>
                          <p className="text-[11px] text-[#A0A0A0] mt-0.5 leading-relaxed">
                            This determines whether members who haven&apos;t set custom notifications receive alerts for every message. We recommend Only @mentions for a Community Server.
                          </p>
                        </div>
                        <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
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
                                className={`w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 transition cursor-pointer disabled:opacity-60 border border-transparent ${
                                  selected
                                    ? 'bg-[#1E1E1E] border-white/50 text-white'
                                    : 'bg-[#151515] text-[#E5E5E5] hover:bg-[#1E1E1E]'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="text-sm font-medium">{opt.title}</div>
                                  <div className="text-[11px] text-[#A0A0A0] mt-0.5">{opt.desc}</div>
                                </div>
                                <span
                                  aria-hidden="true"
                                  className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                    selected ? 'border-white bg-white text-black' : 'border-[#A0A0A0]'
                                  }`}
                                >
                                  {selected && <span className="w-2 h-2 rounded-full bg-black" />}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Boost Progress Bar Toggle */}
                      <div className="space-y-2">
                        <div className="px-1">
                          <h4 className="text-xs font-semibold text-white">Boost Progress Bar</h4>
                          <p className="text-[11px] text-[#A0A0A0] mt-0.5 leading-relaxed">
                            This progress bar will display in your channel list, attached to your server name (or server banner if you have one set).
                          </p>
                        </div>
                        <div className="rounded-[20px] bg-[#151515] border border-[#303030] p-4 space-y-2.5">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={showBoostProgressBar}
                            disabled={!perms.manage_group_settings && !perms.edit_group_info}
                            onClick={() => setShowBoostProgressBar((v) => !v)}
                            className="w-full flex items-center justify-between gap-3 text-left cursor-pointer disabled:opacity-60"
                          >
                            <div className="text-sm font-medium text-white">Show Boost Progress Bar</div>
                            <span
                              className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition ${
                                showBoostProgressBar
                                  ? 'bg-white justify-end'
                                  : 'bg-[#1E1E1E] border border-[#303030] justify-start'
                              }`}
                            >
                              <span
                                className={`w-5 h-5 rounded-full ${
                                  showBoostProgressBar ? 'bg-black' : 'bg-[#A0A0A0]'
                                }`}
                              />
                            </span>
                          </button>
                          {showBoostProgressBar && (
                            <div className="pt-1">
                              <div className="flex justify-between text-[11px] text-[#A0A0A0] mb-1 tabular-nums">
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
                      </div>

                      {/* Server Description with 300-char counter */}
                      <div className="space-y-1.5">
                        <label className="block text-xs font-semibold text-white px-1">
                          Server Description
                        </label>
                        <div className="relative rounded-[20px] bg-[#151515] border border-[#303030] focus-within:border-white/40 transition-colors">
                          <textarea
                            rows={3}
                            maxLength={300}
                            value={description}
                            disabled={!perms.edit_group_info}
                            onChange={(e) => setDescription(e.target.value.slice(0, 300))}
                            placeholder="Tell the world a bit about this server."
                            className="w-full p-4 pb-8 rounded-[20px] bg-transparent text-sm text-white placeholder:text-[#A0A0A0]/70 focus:outline-none disabled:opacity-60 resize-none"
                          />
                          <span className="absolute bottom-2.5 right-4 text-[11px] font-mono-tabular text-[#A0A0A0]">
                            {Math.max(0, 300 - description.length)}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#A0A0A0] px-1">
                          Describe your community. This description will be displayed in external embeds of this server&apos;s invite link.
                        </p>
                      </div>

                      {/* Community Category */}
                      <div className="space-y-1.5">
                        <label className="block text-xs font-semibold text-[#A0A0A0] px-1">
                          Community Category
                        </label>
                        <select
                          value={category}
                          disabled={!perms.edit_group_info}
                          onChange={(e) => setCategory(e.target.value)}
                          className="w-full min-h-[46px] px-4 rounded-[18px] bg-[#151515] border border-[#303030] text-sm text-white focus:outline-none focus:border-white/40 disabled:opacity-60"
                        >
                          {GROUP_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat} className="bg-[#151515] text-white">
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>

                      {isPlatformAdmin && (
                        <div className="p-3.5 rounded-[20px] bg-[#151515] border border-white/30 space-y-2">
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
                              className="min-h-[38px] px-3 rounded-xl bg-black border border-[#303030] text-xs font-semibold text-white cursor-pointer"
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
                              className="min-h-[38px] px-3 rounded-xl bg-black border border-[#303030] text-xs font-semibold text-white cursor-pointer"
                            >
                              {effectiveGroup.is_featured ? 'Unfeature Community' : 'Mark Featured'}
                            </button>
                          </div>
                        </div>
                      )}

                      {!perms.edit_group_info && (
                        <p className="text-[11px] text-[#A0A0A0] bg-[#151515] border border-[#303030] rounded-[16px] px-3.5 py-2.5">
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
                          className="w-full min-h-[46px] px-6 rounded-[18px] bg-white hover:bg-neutral-200 text-black text-sm font-bold cursor-pointer disabled:opacity-50"
                        >
                          {saving ? 'Saving...' : 'Save Group Settings'}
                        </button>
                      )}

                      {isOwner && onDeleteGroup && (
                        <button
                          type="button"
                          onClick={() => setSection('danger')}
                          className="w-full min-h-[48px] px-4 rounded-[20px] bg-[#151515] hover:bg-[#1E1E1E] border border-[#303030] hover:border-white/40 text-white text-sm font-semibold flex items-center justify-between cursor-pointer transition-colors"
                        >
                          <span>Delete Server</span>
                          <Trash2 className="w-4 h-4 text-[#A0A0A0]" />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* 2. PERSONALIZATION */}
                {section === 'personalization' && (
                  <div className="space-y-5">
                    <div className="px-1">
                      <h3 className="text-xs font-semibold text-white">
                        Personalization & Branding
                      </h3>
                      <p className="text-[11px] text-[#A0A0A0] mt-0.5">
                        Upload custom group logo, banner artwork, accent shade, and icon badge.
                      </p>
                    </div>

                    {isSafeMediaUrl(bannerUrl) && (
                      <div className="h-28 rounded-[20px] overflow-hidden border border-[#303030]">
                        <img
                          src={bannerUrl!}
                          alt="Group banner"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}

                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                      <label
                        className={`px-4 py-3.5 flex items-center justify-between gap-3 ${
                          perms.edit_group_info
                            ? 'hover:bg-[#1E1E1E]/60 cursor-pointer'
                            : 'opacity-50 cursor-not-allowed pointer-events-none'
                        }`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <Upload className="w-4 h-4 text-white shrink-0" />
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-white">Upload Group Logo</span>
                            <span className="block text-xs text-[#A0A0A0]">PNG, JPG, WEBP up to 10MB</span>
                          </span>
                        </span>
                        <span className="text-xs text-[#A0A0A0] shrink-0">Choose &rsaquo;</span>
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
                        className={`px-4 py-3.5 flex items-center justify-between gap-3 ${
                          perms.edit_group_info
                            ? 'hover:bg-[#1E1E1E]/60 cursor-pointer'
                            : 'opacity-50 cursor-not-allowed pointer-events-none'
                        }`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <ImageIcon className="w-4 h-4 text-white shrink-0" />
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-white">Upload Group Banner</span>
                            <span className="block text-xs text-[#A0A0A0]">16:9 recommended cover</span>
                          </span>
                        </span>
                        <span className="text-xs text-[#A0A0A0] shrink-0">Choose &rsaquo;</span>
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

                    <div className="space-y-2">
                      <p className="px-1 text-xs font-semibold text-white">Accent Shade</p>
                      <div className="rounded-[20px] bg-[#151515] border border-[#303030] p-4 flex flex-wrap gap-2">
                        {ACCENT_SWATCHES.map((swatch) => (
                          <button
                            key={swatch}
                            type="button"
                            disabled={!perms.edit_group_info}
                            onClick={() => setAccentColor(swatch)}
                            aria-label={`Select accent color ${swatch}`}
                            style={{ backgroundColor: swatch }}
                            className={`w-9 h-9 rounded-[12px] border-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                              accentColor === swatch ? 'border-white scale-105' : 'border-[#303030]'
                            }`}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="px-1 text-xs font-semibold text-white">Group Icon Emblem</p>
                      <div className="rounded-[20px] bg-[#151515] border border-[#303030] p-4 flex flex-wrap gap-2">
                        {ICON_EMOJIS.map((em) => (
                          <button
                            key={em}
                            type="button"
                            disabled={!perms.edit_group_info}
                            onClick={() => setIconEmoji(em)}
                            className={`w-10 h-10 rounded-[12px] border text-lg flex items-center justify-center cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                              iconEmoji === em
                                ? 'bg-white text-black border-white/30'
                                : 'bg-[#1E1E1E] border-[#303030] hover:border-white/40'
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
                        className="w-full min-h-[46px] px-5 rounded-[18px] bg-white hover:bg-neutral-200 text-black text-sm font-bold cursor-pointer"
                      >
                        {saving ? 'Saving...' : 'Save Personalization'}
                      </button>
                    )}
                  </div>
                )}

                {/* 3. ROLES & PERMISSIONS */}
                {section === 'roles' && (
                  <div className="space-y-5">
                    <div className="flex items-start justify-between gap-3 px-1">
                      <div>
                        <h3 className="font-display text-base font-bold text-white">
                          Roles & Hierarchy
                        </h3>
                        <p className="text-xs text-[#A0A0A0] mt-0.5 leading-relaxed">
                          @everyone is the base role. Higher roles follow hierarchy, multiple roles combine, and Administrator bypasses channel restrictions.
                        </p>
                      </div>
                    </div>

                    {perms.manage_roles && (
                      <div className="space-y-4">
                        <button
                          type="button"
                          onClick={() => setRoleWizardOpen(true)}
                          className="w-full min-h-[46px] px-4 rounded-[18px] bg-white text-black text-sm font-bold flex items-center justify-center gap-2 hover:bg-neutral-200 transition cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          Create Role
                        </button>

                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (newRoleName.trim().length < 2) return;
                            setSaving(true);
                            setBannerError(null);
                            try {
                              const safeHex = normalizeHexColor(newRoleColor, '#FFFFFF');
                              const created = await api.createCustomGroupRole(effectiveGroup.id, {
                                name: newRoleName.trim(),
                                color: safeHex,
                                icon_emoji: newRoleIcon.trim() || null,
                                permissions: {},
                              });
                              setNewRoleName('');
                              setNewRoleIcon('');
                              setNewRoleColor('#FFFFFF');
                              setSelectedRoleId(created.id);
                              await notifySaved(`Created role "${created.name}".`);
                            } catch (err) {
                              setBannerError(api.extractApiErrorMessage(err));
                            } finally {
                              setSaving(false);
                            }
                          }}
                          className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden"
                        >
                          <div className="px-4 py-3 flex items-center justify-between gap-3">
                            <span className="text-sm font-medium text-white shrink-0">Role Name</span>
                            <input
                              type="text"
                              value={newRoleName}
                              onChange={(e) => setNewRoleName(e.target.value)}
                              placeholder="Enter role name"
                              maxLength={32}
                              className="flex-1 min-w-0 bg-transparent text-sm text-white text-right placeholder:text-[#A0A0A0]/60 focus:outline-none"
                            />
                          </div>
                          <div className="px-4 py-3 flex items-center justify-between gap-3">
                            <span className="text-sm font-medium text-white shrink-0">HEX Color Code</span>
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={newRoleColor}
                                onChange={(e) => {
                                  const raw = e.target.value.startsWith('#')
                                    ? e.target.value
                                    : `#${e.target.value}`;
                                  setNewRoleColor(raw.slice(0, 7).toUpperCase());
                                }}
                                placeholder="#FF2829"
                                maxLength={7}
                                aria-label="HEX Color Code"
                                className="w-24 bg-black border border-[#303030] rounded-[10px] px-2.5 h-8 font-mono text-xs text-white text-right focus:outline-none focus:border-white"
                              />
                              <button
                                type="button"
                                onClick={() => setNewRoleColorPickerOpen(true)}
                                className="h-8 px-2.5 rounded-[10px] bg-[#1E1E1E] border border-[#303030] hover:border-white/50 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
                              >
                                <span
                                  className="w-3.5 h-3.5 rounded-full border border-white/25"
                                  style={{ backgroundColor: isValidHexColor(newRoleColor) ? newRoleColor : '#FFFFFF' }}
                                />
                                Picker
                              </button>
                            </div>
                          </div>
                          <div className="p-3 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setNewRoleName('');
                                setNewRoleIcon('');
                                setNewRoleColor('#FFFFFF');
                              }}
                              className="h-10 px-4 rounded-[14px] bg-[#1E1E1E] border border-[#303030] text-xs font-semibold text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={saving || newRoleName.trim().length < 2}
                              className="flex-1 h-10 px-4 rounded-[14px] bg-white hover:bg-neutral-200 text-black text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Create Role
                            </button>
                          </div>
                        </form>
                      </div>
                    )}

                    {/* Role Hierarchy Display (Role Name, Color, Real Member Count, Reorder) */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                      <div className="lg:col-span-5 rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden self-start">
                        <div className="px-4 py-2.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#A0A0A0]">
                          <span>Roles ({rolesList.length})</span>
                          <span>Members</span>
                        </div>
                        {rolesList.length === 0 ? (
                          <p className="px-4 py-6 text-xs text-[#A0A0A0] text-center">
                            No roles loaded yet. Run Migration 029 to initialize @everyone and custom roles.
                          </p>
                        ) : (
                          rolesList.map((r, idx) => {
                            const displayName = formatRoleDisplayName(r);
                            const count = typeof r.member_count === 'number' ? r.member_count : (roleMemberCounts[r.id] ?? 0);
                            const isActive = selectedRole?.id === r.id;
                            const canMoveUp = perms.manage_roles && !reorderingRoles && idx > 0 && r.slug !== 'owner';
                            const canMoveDown = perms.manage_roles && !reorderingRoles && idx < rolesList.length - 1 && r.slug !== 'owner';

                            const moveRole = async (delta: -1 | 1) => {
                              const nextIdx = idx + delta;
                              if (nextIdx < 0 || nextIdx >= rolesList.length) return;
                              const nextList = [...rolesList];
                              const [moved] = nextList.splice(idx, 1);
                              nextList.splice(nextIdx, 0, moved);
                              setReorderingRoles(true);
                              setBannerError(null);
                              try {
                                await api.reorderGroupRoles(
                                  effectiveGroup.id,
                                  nextList.map((item) => item.id)
                                );
                                await notifySaved('Role hierarchy updated.');
                              } catch (err) {
                                setBannerError(api.extractApiErrorMessage(err));
                              } finally {
                                setReorderingRoles(false);
                              }
                            };

                            return (
                              <div
                                key={r.id}
                                className={`px-3 py-2.5 flex items-center justify-between gap-2 transition-colors ${
                                  isActive ? 'bg-[#1E1E1E]' : 'bg-[#151515] hover:bg-[#1E1E1E]/60'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => setSelectedRoleId(r.id)}
                                  className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
                                >
                                  <span
                                    className="w-3 h-3 rounded-full shrink-0 border border-white/15"
                                    style={{ backgroundColor: r.color || '#FFFFFF' }}
                                  />
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-white truncate" style={{ color: r.color || '#FFFFFF' }}>
                                      {displayName}
                                    </div>
                                    <div className="text-[10px] text-[#A0A0A0]">
                                      {isEveryoneRole(r) ? 'Base role' : r.is_system ? 'System' : r.color}
                                    </div>
                                  </div>
                                </button>

                                <div className="flex items-center gap-1 shrink-0">
                                  <span className="text-xs font-mono-tabular text-[#A0A0A0] mr-1">
                                    {count}
                                  </span>
                                  {perms.manage_roles && r.slug !== 'owner' && (
                                    <div className="flex items-center gap-0.5">
                                      <button
                                        type="button"
                                        disabled={!canMoveUp}
                                        onClick={() => void moveRole(-1)}
                                        aria-label={`Move ${displayName} up`}
                                        className="w-7 h-7 rounded-[9px] bg-black border border-[#303030] flex items-center justify-center text-neutral-300 hover:text-white disabled:opacity-30 cursor-pointer"
                                      >
                                        <ArrowUp className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={!canMoveDown}
                                        onClick={() => void moveRole(1)}
                                        aria-label={`Move ${displayName} down`}
                                        className="w-7 h-7 rounded-[9px] bg-black border border-[#303030] flex items-center justify-center text-neutral-300 hover:text-white disabled:opacity-30 cursor-pointer"
                                      >
                                        <ArrowDown className="w-3 h-3" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>

                      {/* Edit Role & Full 28-Permission Editor */}
                      <div className="lg:col-span-7 space-y-3">
                        {selectedRole ? (
                          (() => {
                            const locked =
                              selectedRole.slug === 'owner' ||
                              (selectedRole.slug === 'admin' && !isOwner) ||
                              !perms.manage_roles;
                            const roleCount =
                              typeof selectedRole.member_count === 'number'
                                ? selectedRole.member_count
                                : (roleMemberCounts[selectedRole.id] ?? 0);

                            return (
                              <>
                                <div className="rounded-[20px] bg-[#151515] border border-[#303030] p-4 space-y-3.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <span
                                        className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/20"
                                        style={{ backgroundColor: editRoleColor }}
                                      />
                                      <div className="min-w-0">
                                        <div className="font-display text-sm font-bold text-white truncate">
                                          Edit Role · {formatRoleDisplayName(selectedRole)}
                                        </div>
                                        <div className="text-[11px] text-[#A0A0A0] tabular-nums">
                                          {roleCount} {roleCount === 1 ? 'member' : 'members'}
                                          {selectedRole.slug === 'owner' ? ' · Full immutable control' : ''}
                                        </div>
                                      </div>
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
                                        className="h-9 px-3 rounded-[12px] bg-[#1E1E1E] border border-[#303030] hover:border-white/40 text-white text-xs font-medium cursor-pointer disabled:opacity-45 shrink-0"
                                      >
                                        Delete Role
                                      </button>
                                    )}
                                  </div>

                                  {!locked && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                                      <div>
                                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#A0A0A0] mb-1">
                                          Role Name
                                        </label>
                                        <input
                                          type="text"
                                          value={editRoleName}
                                          disabled={selectedRole.is_system}
                                          onChange={(e) => {
                                            setEditRoleName(e.target.value);
                                            setEditRoleDirty(true);
                                          }}
                                          maxLength={32}
                                          className="w-full h-10 rounded-[12px] bg-black border border-[#303030] px-3 text-sm text-white disabled:opacity-60 focus:outline-none focus:border-white"
                                        />
                                      </div>
                                      <div>
                                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#A0A0A0] mb-1">
                                          HEX Color Code
                                        </label>
                                        <div className="flex items-center gap-2">
                                          <input
                                            type="text"
                                            value={editRoleColor}
                                            onChange={(e) => {
                                              const raw = e.target.value.startsWith('#')
                                                ? e.target.value
                                                : `#${e.target.value}`;
                                              setEditRoleColor(raw.slice(0, 7).toUpperCase());
                                              setEditRoleDirty(true);
                                            }}
                                            placeholder="#FF2829"
                                            maxLength={7}
                                            className="flex-1 min-w-0 h-10 rounded-[12px] bg-black border border-[#303030] px-3 font-mono text-xs text-white focus:outline-none focus:border-white"
                                          />
                                          <button
                                            type="button"
                                            onClick={() => setEditRoleColorPickerOpen(true)}
                                            className="h-10 px-3 rounded-[12px] bg-black border border-[#303030] hover:border-white/50 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer shrink-0"
                                          >
                                            <span
                                              className="w-3.5 h-3.5 rounded-full border border-white/25"
                                              style={{ backgroundColor: isValidHexColor(editRoleColor) ? editRoleColor : '#FFFFFF' }}
                                            />
                                            Picker
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  )}

                                  {!locked && editRoleDirty && (
                                    <div className="flex items-center justify-end gap-2 pt-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditRoleName(formatRoleDisplayName(selectedRole));
                                          setEditRoleColor(normalizeHexColor(selectedRole.color || '#FFFFFF', '#FFFFFF'));
                                          setEditRolePerms({ ...(selectedRole.permissions ?? {}) });
                                          setEditRoleDirty(false);
                                        }}
                                        className="h-9 px-4 rounded-[12px] bg-[#1E1E1E] border border-[#303030] text-xs font-semibold text-white cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        disabled={saving}
                                        onClick={async () => {
                                          setSaving(true);
                                          setBannerError(null);
                                          try {
                                            await api.updateGroupRoleDef(effectiveGroup.id, selectedRole.id, {
                                              ...(!selectedRole.is_system ? { name: editRoleName.trim() } : {}),
                                              color: normalizeHexColor(editRoleColor, '#FFFFFF'),
                                              permissions: editRolePerms,
                                            });
                                            setEditRoleDirty(false);
                                            await notifySaved(`Saved ${formatRoleDisplayName(selectedRole)}.`);
                                          } catch (err) {
                                            setBannerError(api.extractApiErrorMessage(err));
                                          } finally {
                                            setSaving(false);
                                          }
                                        }}
                                        className="h-9 px-5 rounded-[12px] bg-white text-black text-xs font-bold cursor-pointer disabled:opacity-45"
                                      >
                                        {saving ? 'Saving...' : 'Save'}
                                      </button>
                                    </div>
                                  )}
                                </div>

                                <PermissionsEditor
                                  permissions={editRolePerms}
                                  disabled={locked}
                                  compact
                                  onChange={(next) => {
                                    setEditRolePerms(next);
                                    setEditRoleDirty(true);
                                  }}
                                />
                              </>
                            );
                          })()
                        ) : (
                          <div className="rounded-[20px] bg-[#151515] border border-[#303030] px-4 py-8 text-xs text-[#A0A0A0] text-center">
                            Select a role on the left or create a new role to edit its permissions.
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* 3b. PERMISSIONS OVERVIEW */}
                {section === 'permissions' && (
                  <div className="space-y-4">
                    <div className="px-1">
                      <h3 className="font-display text-base font-bold text-white">
                        Permission Hierarchy
                      </h3>
                      <p className="text-xs text-[#A0A0A0] mt-0.5 leading-relaxed">
                        Permissions are enforced by the backend server on every action, message, and channel.
                      </p>
                    </div>

                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                      <div className="px-4 py-3.5">
                        <div className="text-sm font-semibold text-white">1. @everyone Base Role</div>
                        <div className="text-xs text-[#A0A0A0] mt-0.5">
                          Applies to all members by default. Configure baseline messaging, media, and voice permissions.
                        </div>
                      </div>
                      <div className="px-4 py-3.5">
                        <div className="text-sm font-semibold text-white">2. Combined Multiple Roles</div>
                        <div className="text-xs text-[#A0A0A0] mt-0.5">
                          When a member holds multiple roles, allowed permissions combine together automatically.
                        </div>
                      </div>
                      <div className="px-4 py-3.5">
                        <div className="text-sm font-semibold text-white">3. Channel-Specific Overrides</div>
                        <div className="text-xs text-[#A0A0A0] mt-0.5">
                          Override Allow/Deny per channel or category for any role or individual member.
                        </div>
                      </div>
                      <div className="px-4 py-3.5">
                        <div className="text-sm font-semibold text-white">4. Administrator & Owner</div>
                        <div className="text-xs text-[#A0A0A0] mt-0.5">
                          Administrator bypasses channel restrictions. Owner retains full immutable control of the group.
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          const base = rolesList.find((r) => isEveryoneRole(r));
                          if (base) setSelectedRoleId(base.id);
                          setSection('roles');
                        }}
                        className="min-h-[46px] px-4 rounded-[16px] bg-white text-black text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Crown className="w-4 h-4" />
                        Edit @everyone Permissions
                      </button>
                      <button
                        type="button"
                        onClick={() => setSection('channels')}
                        className="min-h-[46px] px-4 rounded-[16px] bg-[#151515] border border-[#303030] hover:border-white/40 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Hash className="w-4 h-4" />
                        Manage Channel Overrides
                      </button>
                    </div>
                  </div>
                )}

                {/* 3c. BOOST SECTION */}
                {section === 'boost' && (() => {
                  const boostCount = effectiveGroup?.boost_count ?? 0;
                  const boostLevel = effectiveGroup?.boost_level ?? (boostCount >= 14 ? 3 : boostCount >= 7 ? 2 : boostCount >= 2 ? 1 : 0);
                  const nextTarget = boostLevel === 0 ? 2 : boostLevel === 1 ? 7 : 14;
                  const progressPct = Math.min(100, Math.round((boostCount / nextTarget) * 100));
                  return (
                    <div className="space-y-4">
                      <div className="px-1">
                        <h3 className="font-display text-base font-bold text-white">
                          Group Boost
                        </h3>
                        <p className="text-xs text-[#A0A0A0] mt-0.5">
                          Real community boost level and progress toward the next tier.
                        </p>
                      </div>

                      <div className="rounded-[20px] bg-[#151515] border border-[#303030] p-5 space-y-4">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <div className="text-xs text-[#A0A0A0]">Current Level</div>
                            <div className="font-display text-2xl font-bold text-white tabular-nums mt-0.5">
                              Level {boostLevel}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-xs text-[#A0A0A0]">Total Boosts</div>
                            <div className="font-display text-2xl font-bold text-white tabular-nums mt-0.5">
                              {boostCount} / {nextTarget}
                            </div>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="w-full h-2.5 rounded-full bg-black border border-[#303030] overflow-hidden">
                            <div
                              className="h-full bg-white rounded-full transition-all duration-300"
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                          <div className="flex justify-between text-[11px] text-[#A0A0A0] tabular-nums">
                            <span>{progressPct}% to next level</span>
                            <span>{Math.max(0, nextTarget - boostCount)} boosts needed</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={boostingServer}
                          onClick={async () => {
                            setBoostingServer(true);
                            setBannerError(null);
                            try {
                              await api.boostCommunity(effectiveGroup.id);
                              await notifySaved('Group boosted!');
                            } catch (err) {
                              setBannerError(api.extractApiErrorMessage(err));
                            } finally {
                              setBoostingServer(false);
                            }
                          }}
                          className="w-full h-11 rounded-[16px] bg-white text-black text-sm font-bold flex items-center justify-center gap-2 hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                        >
                          <Zap className="w-4 h-4" />
                          {boostingServer ? 'Boosting...' : 'Boost Group'}
                        </button>
                      </div>

                      <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                        {[
                          { lvl: 1, req: 2, perks: 'Expanded emoji slots & custom invite background' },
                          { lvl: 2, req: 7, perks: 'HD voice quality & banner personalization' },
                          { lvl: 3, req: 14, perks: 'Max upload limits & VIP community badge' },
                        ].map((tier) => (
                          <div key={tier.lvl} className="px-4 py-3.5 flex items-center justify-between gap-3">
                            <div>
                              <div className="text-sm font-semibold text-white">Level {tier.lvl}</div>
                              <div className="text-xs text-[#A0A0A0] mt-0.5">{tier.perks}</div>
                            </div>
                            <span className="text-xs font-mono-tabular text-[#A0A0A0] shrink-0">
                              {boostCount >= tier.req ? 'Unlocked' : `${tier.req} boosts`}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* 4. MEMBERS */}
                {section === 'members' && (
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <div className="px-1">
                        <h3 className="text-xs font-semibold text-white">
                          Members ({members.length})
                        </h3>
                        <p className="text-[11px] text-[#A0A0A0] mt-0.5">
                          Search members, assign roles, mute, kick, or invite friends directly.
                        </p>
                      </div>
                      <div className="relative rounded-[18px] bg-[#151515] border border-[#303030] overflow-hidden">
                        <Search className="w-4 h-4 text-[#A0A0A0] absolute left-4 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={memberSearch}
                          onChange={(e) => setMemberSearch(e.target.value)}
                          placeholder="Search members..."
                          className="w-full min-h-[46px] pl-10 pr-4 bg-transparent text-sm text-white placeholder:text-[#A0A0A0]/60 focus:outline-none"
                        />
                      </div>
                    </div>

                    {invitableFriends.length > 0 && perms.invite_members && (
                      <div className="space-y-2">
                        <div className="px-1">
                          <h4 className="text-xs font-semibold text-white">Invite a Friend</h4>
                        </div>
                        <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                            <span className="flex items-center gap-2 text-sm font-medium text-white shrink-0">
                              <UserPlus className="w-4 h-4 text-white" />
                              Friend
                            </span>
                            <select
                              value={inviteFriendId}
                              onChange={(e) => setInviteFriendId(e.target.value)}
                              className="flex-1 min-w-0 bg-transparent text-sm text-white text-right focus:outline-none cursor-pointer"
                            >
                              <option value="" className="bg-[#151515]">Select friend...</option>
                              {invitableFriends.map((f) => (
                                <option key={f.peer!.id} value={f.peer!.id} className="bg-[#151515]">
                                  {f.peer!.display_name}
                                  {f.peer!.username ? ` (@${f.peer!.username})` : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="p-3.5">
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
                              className="w-full min-h-[44px] px-4 rounded-[16px] bg-white hover:bg-neutral-200 text-black text-sm font-bold disabled:opacity-45 cursor-pointer"
                            >
                              Invite Friend
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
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
                            className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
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
                                <div className="text-[11px] text-[#A0A0A0] flex flex-wrap items-center gap-1.5 capitalize">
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
                                      className="h-8 px-2 rounded-lg bg-black border border-[#303030] text-xs text-white"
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
                                        className="h-8 px-2 rounded-lg bg-black border border-[#303030] text-xs text-white"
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
                                    className="h-8 px-2.5 rounded-lg bg-black border border-[#303030] text-[11px] text-[#A0A0A0] hover:text-white cursor-pointer"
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
                      <div className="space-y-2">
                        <div className="px-1">
                          <h3 className="text-xs font-semibold text-white">Primary Invite Link</h3>
                          <p className="text-[11px] text-[#A0A0A0] mt-0.5">
                            Share this code or link so others can join this server.
                          </p>
                        </div>
                        <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                            <span className="text-sm font-medium text-white">Invite Code</span>
                            <span className="font-mono-tabular text-sm font-bold text-white">
                              {effectiveGroup.invite_code}
                            </span>
                          </div>
                          <div className="p-3.5 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => copyText(effectiveGroup.invite_code!, 'code')}
                              className="flex-1 min-h-[42px] px-4 rounded-[14px] bg-[#1E1E1E] border border-[#303030] text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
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
                              className="flex-1 min-h-[42px] px-4 rounded-[14px] bg-white hover:bg-neutral-200 text-black text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Link2 className="w-3.5 h-3.5" />
                              {copiedCode === 'link' ? 'Link Copied' : 'Copy Link'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {perms.invite_members && (
                      <div className="space-y-2">
                        <div className="px-1">
                          <h4 className="text-xs font-semibold text-white">Create Custom Invite Link</h4>
                          <p className="text-[11px] text-[#A0A0A0] mt-0.5">
                            Configure expiration time and maximum uses before generating.
                          </p>
                        </div>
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
                          className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden"
                        >
                          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                            <span className="text-sm font-medium text-white shrink-0">Expire After</span>
                            <select
                              value={inviteHours}
                              onChange={(e) => setInviteHours(e.target.value)}
                              className="bg-transparent text-sm text-[#A0A0A0] text-right focus:outline-none cursor-pointer"
                            >
                              <option value="1" className="bg-[#151515] text-white">1 hour</option>
                              <option value="24" className="bg-[#151515] text-white">24 hours</option>
                              <option value="168" className="bg-[#151515] text-white">7 days</option>
                              <option value="never" className="bg-[#151515] text-white">Never</option>
                            </select>
                          </div>
                          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                            <span className="text-sm font-medium text-white shrink-0">Max Uses</span>
                            <select
                              value={inviteMaxUses}
                              onChange={(e) => setInviteMaxUses(e.target.value)}
                              className="bg-transparent text-sm text-[#A0A0A0] text-right focus:outline-none cursor-pointer"
                            >
                              <option value="1" className="bg-[#151515] text-white">1 use</option>
                              <option value="5" className="bg-[#151515] text-white">5 uses</option>
                              <option value="25" className="bg-[#151515] text-white">25 uses</option>
                              <option value="100" className="bg-[#151515] text-white">100 uses</option>
                              <option value="unlimited" className="bg-[#151515] text-white">Unlimited</option>
                            </select>
                          </div>
                          <div className="p-3.5">
                            <button
                              type="submit"
                              disabled={saving}
                              className="w-full min-h-[44px] px-4 rounded-[16px] bg-white hover:bg-neutral-200 text-black text-sm font-bold cursor-pointer disabled:opacity-45"
                            >
                              Generate Link
                            </button>
                          </div>
                        </form>
                      </div>
                    )}

                    {invitesList.length > 0 && (
                      <div className="space-y-2">
                        <p className="px-1 text-xs font-semibold text-white">
                          Generated Invites ({invitesList.length})
                        </p>
                        <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                          {invitesList.map((inv) => (
                            <div
                              key={inv.id}
                              className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-2"
                            >
                              <div>
                                <p className="font-mono-tabular text-sm font-bold text-white">
                                  {inv.token} {inv.is_revoked ? '· Revoked' : ''}
                                </p>
                                <p className="text-[11px] font-mono-tabular text-[#A0A0A0] mt-0.5">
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
                                      className="px-3 py-1.5 rounded-[12px] bg-[#1E1E1E] border border-[#303030] text-xs text-white cursor-pointer"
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
                                      className="px-3 py-1.5 rounded-[12px] bg-white/10 text-white text-xs cursor-pointer disabled:opacity-45"
                                    >
                                      Revoke
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {perms.manage_members && (
                      <div className="space-y-2">
                        <p className="px-1 text-xs font-semibold text-white">
                          Pending Join Requests ({pendingJoinRequests.length})
                        </p>
                        <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                          {pendingJoinRequests.length === 0 ? (
                            <p className="px-4 py-5 text-xs text-[#A0A0A0] text-center">
                              No pending join requests.
                            </p>
                          ) : (
                            pendingJoinRequests.map((jr) => (
                              <div
                                key={jr.id}
                                className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-2"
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
                                  <p className="text-[11px] text-[#A0A0A0] truncate">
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
                                  className="px-3 py-1.5 rounded-lg bg-black border border-[#303030] text-xs text-[#A0A0A0] cursor-pointer disabled:opacity-45"
                                >
                                  Reject
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                        </div>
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
                        <p className="text-xs text-[#A0A0A0]">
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
                            <div className="absolute right-0 mt-2 w-56 rounded-[18px] bg-[#151515] border border-[#303030] p-1.5 z-30 shadow-xl space-y-0.5">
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
                      <div className="space-y-2">
                        <div className="px-1">
                          <h4 className="text-xs font-semibold text-white">Create Category</h4>
                          <p className="text-[11px] text-[#A0A0A0] mt-0.5">
                            Group channels into collapsible sections like Information, Text, and Voice.
                          </p>
                        </div>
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
                            className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden"
                          >
                            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                              <span className="text-sm font-medium text-white shrink-0">Name</span>
                              <input
                                type="text"
                                value={newCatName}
                                onChange={(e) => setNewCatName(e.target.value)}
                                placeholder="e.g. TOURNAMENTS"
                                className="flex-1 min-w-0 bg-transparent text-sm text-white text-right placeholder:text-[#A0A0A0]/60 focus:outline-none"
                              />
                            </div>
                            <div className="p-3.5">
                              <button
                                type="submit"
                                disabled={saving || !newCatName.trim()}
                                className="w-full min-h-[44px] px-4 rounded-[16px] bg-white hover:bg-neutral-200 text-black text-sm font-bold cursor-pointer disabled:opacity-45"
                              >
                                + Create Category
                              </button>
                            </div>
                          </form>
                        </div>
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
                              className={`px-3 py-2.5 rounded-xl bg-[#151515] border flex flex-wrap items-center justify-between gap-2 transition ${
                                dragOverCatId === cat.id
                                  ? 'border-white/40 bg-white/10'
                                  : 'border-white/[0.08]'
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
                                    className="h-8 px-2.5 rounded-lg border border-[#303030] text-xs text-neutral-300 cursor-pointer"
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
                                    <Lock className="w-3 h-3 text-[#A0A0A0] shrink-0" />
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
                                      className="p-1.5 rounded-lg bg-black border border-[#303030] text-neutral-300 hover:text-white cursor-pointer"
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
                                    className="p-1.5 rounded-lg bg-black border border-[#303030] text-neutral-300 hover:text-white cursor-pointer disabled:opacity-45"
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
                                    className="p-1.5 rounded-lg bg-black border border-[#303030] text-neutral-300 hover:text-white cursor-pointer"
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
                                    className="p-1.5 rounded-lg bg-black border border-[#303030] text-neutral-300 hover:text-white disabled:opacity-35 cursor-pointer"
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
                                    className="p-1.5 rounded-lg bg-black border border-[#303030] text-neutral-300 hover:text-white disabled:opacity-35 cursor-pointer"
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
                        className="space-y-2"
                      >
                        <div className="px-1">
                          <h4 className="text-xs font-semibold text-white">Create New Channel</h4>
                          <p className="text-[11px] text-[#A0A0A0] mt-0.5">
                            Add a text, voice, or announcement channel and assign its category and access rules.
                          </p>
                        </div>
                        <div className="rounded-[20px] bg-[#151515] border border-white/[0.09] p-1.5 space-y-1 overflow-hidden">
                          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                            <span className="text-sm font-medium text-white shrink-0">Channel Name</span>
                            <input
                              type="text"
                              value={newChName}
                              onChange={(e) => setNewChName(e.target.value)}
                              placeholder="e.g. memes"
                              className="flex-1 min-w-0 bg-transparent text-sm text-white text-right placeholder:text-[#A0A0A0]/60 focus:outline-none"
                            />
                          </div>
                          <label className="px-4 py-3.5 flex items-center justify-between gap-3">
                            <span className="text-sm font-medium text-white shrink-0">Channel Type</span>
                            <span className="flex items-center gap-1">
                              <select
                                value={newChType}
                                onChange={(e) => setNewChType(e.target.value as GroupChannelType)}
                                className="appearance-none bg-transparent text-xs font-medium text-[#A0A0A0] text-right focus:outline-none cursor-pointer"
                              >
                                <option value="text" className="bg-[#151515] text-white">Text Channel</option>
                                <option value="announcement" className="bg-[#151515] text-white">Announcement Channel</option>
                                <option value="media" className="bg-[#151515] text-white">Media & Clips</option>
                                <option value="memes" className="bg-[#151515] text-white">Memes</option>
                                <option value="staff" className="bg-[#151515] text-white">Private Staff Room</option>
                                <option value="voice" className="bg-[#151515] text-white">Voice Room</option>
                              </select>
                              <ChevronRight className="w-4 h-4 text-[#A0A0A0] shrink-0 pointer-events-none" />
                            </span>
                          </label>
                          <label className="px-4 py-3.5 flex items-center justify-between gap-3">
                            <span className="text-sm font-medium text-white shrink-0">Category</span>
                            <span className="flex items-center gap-1 min-w-0">
                              <select
                                value={newChCategoryId}
                                onChange={(e) => setNewChCategoryId(e.target.value)}
                                className="appearance-none bg-transparent text-xs font-medium text-[#A0A0A0] text-right focus:outline-none cursor-pointer max-w-[160px] truncate"
                              >
                                <option value="" className="bg-[#151515] text-white">No category</option>
                                {categoriesList.map((cat) => (
                                  <option key={cat.id} value={cat.id} className="bg-[#151515] text-white">
                                    {cat.name}
                                  </option>
                                ))}
                              </select>
                              <ChevronRight className="w-4 h-4 text-[#A0A0A0] shrink-0 pointer-events-none" />
                            </span>
                          </label>
                          <label className="px-4 py-3.5 flex items-center justify-between gap-3">
                            <span className="text-sm font-medium text-white shrink-0">Slowmode</span>
                            <span className="flex items-center gap-1">
                              <select
                                value={newChSlowmode}
                                onChange={(e) => setNewChSlowmode(Number(e.target.value))}
                                className="appearance-none bg-transparent text-xs font-medium text-[#A0A0A0] text-right focus:outline-none cursor-pointer"
                              >
                                <option value={0} className="bg-[#151515] text-white">Off</option>
                                <option value={5} className="bg-[#151515] text-white">5s</option>
                                <option value={15} className="bg-[#151515] text-white">15s</option>
                                <option value={30} className="bg-[#151515] text-white">30s</option>
                                <option value={60} className="bg-[#151515] text-white">60s</option>
                              </select>
                              <ChevronRight className="w-4 h-4 text-[#A0A0A0] shrink-0 pointer-events-none" />
                            </span>
                          </label>
                          <div className="px-4 py-3.5">
                            <input
                              type="text"
                              value={newChDesc}
                              onChange={(e) => setNewChDesc(e.target.value)}
                              placeholder="Short topic or rules description..."
                              className="w-full bg-transparent text-sm text-white placeholder:text-[#A0A0A0]/60 focus:outline-none"
                            />
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={newChPrivate}
                            onClick={() => setNewChPrivate((v) => !v)}
                            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#1E1E1E] transition-colors cursor-pointer"
                          >
                            <div>
                              <div className="text-sm font-medium text-white">Private Channel</div>
                              <div className="text-[11px] text-[#A0A0A0] mt-0.5">Restrict access to selected roles only.</div>
                            </div>
                            <span
                              className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition-colors ${
                                newChPrivate ? 'bg-white justify-end' : 'bg-[#1E1E1E] border border-[#303030] justify-start'
                              }`}
                            >
                              <span className={`w-5 h-5 rounded-full ${newChPrivate ? 'bg-black' : 'bg-[#A0A0A0]'}`} />
                            </span>
                          </button>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={newChReadonly}
                            onClick={() => setNewChReadonly((v) => !v)}
                            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#1E1E1E] transition-colors cursor-pointer"
                          >
                            <div>
                              <div className="text-sm font-medium text-white">Read-Only for regular members</div>
                              <div className="text-[11px] text-[#A0A0A0] mt-0.5">Only owners, admins, and moderators can post.</div>
                            </div>
                            <span
                              className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition-colors ${
                                newChReadonly ? 'bg-white justify-end' : 'bg-[#1E1E1E] border border-[#303030] justify-start'
                              }`}
                            >
                              <span className={`w-5 h-5 rounded-full ${newChReadonly ? 'bg-black' : 'bg-[#A0A0A0]'}`} />
                            </span>
                          </button>
                          {newChPrivate && (
                            <div className="px-4 py-3.5 space-y-2">
                              <p className="text-xs font-semibold text-white">Allowed Roles</p>
                              <div className="flex flex-wrap gap-2">
                                {(['owner', 'admin', 'moderator', 'staff', 'member'] as const).map(
                                  (r) => {
                                    const checked = newChAllowedRoles.includes(r);
                                    return (
                                      <label
                                        key={r}
                                        className={`px-3 py-1.5 rounded-full border text-xs capitalize cursor-pointer flex items-center gap-1.5 ${
                                          checked
                                            ? 'bg-white text-black border-white font-semibold'
                                            : 'bg-[#1E1E1E] text-[#A0A0A0] border-[#303030]'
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
                          <div className="p-3.5">
                            <button
                              type="submit"
                              disabled={saving || !newChName.trim()}
                              className="w-full min-h-[44px] px-4 rounded-[16px] bg-white hover:bg-neutral-200 text-black text-sm font-bold cursor-pointer disabled:opacity-45"
                            >
                              + Create Channel
                            </button>
                          </div>
                        </div>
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
                            className={`p-3 rounded-xl bg-[#151515] border space-y-3 transition ${
                              dragOverChId === ch.id
                                ? 'border-white/40 bg-white/10'
                                : 'border-white/[0.08]'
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
                                    className="min-h-[36px] px-3 rounded-lg bg-black border border-[#303030] text-xs text-white"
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
                                    className="min-h-[36px] px-3 rounded-lg bg-black border border-[#303030] text-xs text-white"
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
                                    className="min-h-[36px] px-3 rounded-lg bg-black border border-[#303030] text-xs text-white"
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
                                  className="w-full min-h-[36px] px-3 rounded-lg bg-black border border-[#303030] text-xs text-white"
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
                                                : 'bg-black text-neutral-300 border-[#303030]'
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
                                    className="h-8 px-3 rounded-lg border border-[#303030] text-xs text-neutral-300 cursor-pointer"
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
                                        className="h-8 px-2 rounded-lg bg-black border border-[#303030] text-[11px] text-neutral-200"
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
                                          className="p-1.5 rounded-lg bg-black border border-[#303030] text-neutral-300 hover:text-white cursor-pointer"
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
                                        className="p-1.5 rounded-lg bg-black border border-[#303030] text-neutral-300 hover:text-white cursor-pointer disabled:opacity-45"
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
                                        className="p-1.5 rounded-lg bg-black border border-[#303030] text-neutral-300 hover:text-white cursor-pointer"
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
                                      className="p-1.5 rounded-lg bg-black border border-[#303030] text-[#A0A0A0] hover:text-white disabled:opacity-35 cursor-pointer"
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
                                      className="p-1.5 rounded-lg bg-black border border-[#303030] text-[#A0A0A0] hover:text-white disabled:opacity-35 cursor-pointer"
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
                    <div className="px-1">
                      <h3 className="text-xs font-semibold text-white">
                        Server Customization
                      </h3>
                      <p className="text-[11px] text-[#A0A0A0] mt-0.5">
                        Manage server templates, theme preset, custom emoji, stickers, and icons.
                      </p>
                    </div>

                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                      <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                        <span className="text-sm font-medium text-white shrink-0">Server Template</span>
                        <select
                          value={serverTemplate}
                          disabled={!perms.manage_community && !perms.edit_group_info}
                          onChange={(e) => setServerTemplate(e.target.value)}
                          className="bg-transparent text-sm text-[#A0A0A0] text-right focus:outline-none cursor-pointer"
                        >
                          <option value="tiktok" className="bg-[#151515] text-white">TikTok-style</option>
                          <option value="friends" className="bg-[#151515] text-white">Friends</option>
                          <option value="gaming" className="bg-[#151515] text-white">Gaming</option>
                          <option value="private" className="bg-[#151515] text-white">Private</option>
                          <option value="public" className="bg-[#151515] text-white">Public</option>
                          <option value="custom" className="bg-[#151515] text-white">Custom</option>
                        </select>
                      </div>
                      <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                        <span className="text-sm font-medium text-white shrink-0">Theme Preset</span>
                        <select
                          value={themePreset}
                          disabled={!perms.manage_community && !perms.edit_group_info}
                          onChange={(e) => setThemePreset(e.target.value)}
                          className="bg-transparent text-sm text-[#A0A0A0] text-right focus:outline-none cursor-pointer"
                        >
                          <option value="monochrome" className="bg-[#151515] text-white">Monochrome Black</option>
                          <option value="obsidian" className="bg-[#151515] text-white">Obsidian Matte</option>
                          <option value="graphite" className="bg-[#151515] text-white">Graphite Minimal</option>
                          <option value="contrast" className="bg-[#151515] text-white">High Contrast B&W</option>
                        </select>
                      </div>
                      {(perms.manage_community || perms.edit_group_info) && (
                        <div className="p-3.5">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() =>
                              void handlePatchSettings({
                                server_template: serverTemplate,
                                theme_preset: themePreset,
                              })
                            }
                            className="w-full min-h-[44px] px-4 rounded-[16px] bg-white text-black text-sm font-bold cursor-pointer"
                          >
                            Save Customization
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <p className="px-1 text-xs font-semibold text-white">
                        Expressions ({expressionsList.length})
                      </p>
                      <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                        {(perms.manage_community || perms.edit_group_info) && (
                          <>
                            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                              <span className="text-sm font-medium text-white shrink-0">Type</span>
                              <select
                                value={newExprKind}
                                onChange={(e) => setNewExprKind(e.target.value as 'emoji' | 'sticker' | 'icon')}
                                className="bg-transparent text-sm text-[#A0A0A0] text-right focus:outline-none cursor-pointer"
                              >
                                <option value="emoji" className="bg-[#151515] text-white">Emoji</option>
                                <option value="sticker" className="bg-[#151515] text-white">Sticker</option>
                                <option value="icon" className="bg-[#151515] text-white">Custom Icon</option>
                              </select>
                            </div>
                            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                              <span className="text-sm font-medium text-white shrink-0">Name</span>
                              <input
                                type="text"
                                value={newExprName}
                                onChange={(e) => setNewExprName(e.target.value)}
                                placeholder="Short name"
                                className="flex-1 min-w-0 bg-transparent text-sm text-white text-right placeholder:text-[#A0A0A0]/60 focus:outline-none"
                              />
                            </div>
                            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                              <span className="text-sm font-medium text-white shrink-0">Image URL</span>
                              <input
                                type="url"
                                value={newExprUrl}
                                onChange={(e) => setNewExprUrl(e.target.value)}
                                placeholder="https://..."
                                className="flex-1 min-w-0 bg-transparent text-sm text-white text-right placeholder:text-[#A0A0A0]/60 focus:outline-none"
                              />
                            </div>
                            <div className="p-3.5">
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
                                className="w-full min-h-[44px] px-4 rounded-[16px] bg-white text-black text-sm font-bold cursor-pointer disabled:opacity-45"
                              >
                                + Add Expression
                              </button>
                            </div>
                          </>
                        )}
                        <div className="p-4">
                          {expressionsList.length === 0 ? (
                            <p className="text-xs text-[#A0A0A0] text-center py-2">No custom expressions added yet.</p>
                          ) : (
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                              {expressionsList.map((expr) => (
                                <div
                                  key={expr.id}
                                  className="p-2.5 rounded-[14px] bg-[#1E1E1E] border border-[#303030] flex items-center gap-2"
                                >
                                  <img
                                    src={expr.media_url}
                                    alt={expr.name}
                                    referrerPolicy="no-referrer"
                                    className="w-8 h-8 rounded-lg object-cover shrink-0"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-semibold text-white truncate">{expr.name}</p>
                                    <p className="text-[10px] text-[#A0A0A0] uppercase">{expr.kind}</p>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* SECURITY */}
                {section === 'security' && (
                  <div className="space-y-5">
                    <div className="px-1">
                      <h3 className="font-display text-base font-bold text-white">
                        Security & Join Protection
                      </h3>
                      <p className="text-xs text-[#A0A0A0] mt-0.5 leading-relaxed">
                        Protect your community from raids, spam accounts, and suspicious joins.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                      <label className="px-4 py-3.5 flex items-center justify-between gap-3">
                        <span className="text-sm font-medium text-white shrink-0">Verification Level</span>
                        <span className="flex items-center gap-1 min-w-0">
                          <select
                            aria-label="Verification Level"
                            value={securityVerification}
                            disabled={!perms.manage_security && !perms.manage_group_settings}
                            onChange={(e) =>
                              setSecurityVerification(e.target.value as 'none' | 'low' | 'medium' | 'high')
                            }
                            className="appearance-none bg-transparent text-xs font-medium text-[#A0A0A0] text-right focus:outline-none cursor-pointer disabled:opacity-60 max-w-[190px] truncate"
                          >
                            <option value="none" className="bg-[#151515] text-white">None — Open instantly</option>
                            <option value="low" className="bg-[#151515] text-white">Low — Verified email</option>
                            <option value="medium" className="bg-[#151515] text-white">Medium — 5 min account</option>
                            <option value="high" className="bg-[#151515] text-white">High — Manual approval</option>
                          </select>
                          <ChevronRight className="w-4 h-4 text-[#A0A0A0] shrink-0 pointer-events-none" />
                        </span>
                      </label>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={securityJoinProtection}
                        disabled={!perms.manage_security && !perms.manage_group_settings}
                        onClick={() => setSecurityJoinProtection((v) => !v)}
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-[#1E1E1E] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <div>
                          <p className="text-sm font-medium text-white">Join Protection Mode</p>
                          <p className="text-[11px] text-[#A0A0A0] mt-0.5">Rate-limit sudden join spikes</p>
                        </div>
                        <span
                          className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition-colors ${
                            securityJoinProtection ? 'bg-white justify-end' : 'bg-[#1E1E1E] border border-[#303030] justify-start'
                          }`}
                        >
                          <span className={`w-5 h-5 rounded-full ${securityJoinProtection ? 'bg-black' : 'bg-[#A0A0A0]'}`} />
                        </span>
                      </button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={securitySuspiciousAlerts}
                        disabled={!perms.manage_security && !perms.manage_group_settings}
                        onClick={() => setSecuritySuspiciousAlerts((v) => !v)}
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-[#1E1E1E] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <div>
                          <p className="text-sm font-medium text-white">Suspicious Activity Alerts</p>
                          <p className="text-[11px] text-[#A0A0A0] mt-0.5">Flag repeat spam or unusual moderation events</p>
                        </div>
                        <span
                          className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition-colors ${
                            securitySuspiciousAlerts ? 'bg-white justify-end' : 'bg-[#1E1E1E] border border-[#303030] justify-start'
                          }`}
                        >
                          <span className={`w-5 h-5 rounded-full ${securitySuspiciousAlerts ? 'bg-black' : 'bg-[#A0A0A0]'}`} />
                        </span>
                      </button>
                    </div>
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
                        className="w-full min-h-[46px] px-4 rounded-[18px] bg-white hover:bg-neutral-200 text-black text-sm font-bold cursor-pointer disabled:opacity-50"
                      >
                        Save Security Settings
                      </button>
                    )}
                  </div>
                )}

                {/* COMMUNITY */}
                {section === 'community' && (
                  <div className="space-y-5">
                    <div className="px-1">
                      <h3 className="text-xs font-semibold text-white">
                        Community Settings & Welcome Screen
                      </h3>
                      <p className="text-[11px] text-[#A0A0A0] mt-0.5">
                        Configure server tag, member rules, discovery, and onboarding message.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                      <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                        <span className="text-sm font-medium text-white shrink-0">Server Tag</span>
                        <input
                          type="text"
                          maxLength={8}
                          value={serverTag}
                          disabled={!perms.manage_community && !perms.edit_group_info}
                          onChange={(e) => setServerTag(e.target.value.toUpperCase())}
                          placeholder="FLICK"
                          className="w-32 bg-transparent text-sm text-white text-right placeholder:text-[#A0A0A0]/60 focus:outline-none"
                        />
                      </div>
                      <div className="p-4 space-y-2">
                        <label className="block text-xs font-medium text-[#A0A0A0]">Welcome Screen Message</label>
                        <textarea
                          rows={2}
                          maxLength={500}
                          value={welcomeMessage}
                          disabled={!perms.manage_community && !perms.manage_group_settings}
                          onChange={(e) => setWelcomeMessage(e.target.value)}
                          placeholder="Welcome to our community! Pick a channel to start chatting."
                          className="w-full p-3 rounded-[14px] bg-[#1E1E1E] border border-[#303030] text-sm text-white placeholder:text-[#A0A0A0]/60 resize-none focus:outline-none"
                        />
                      </div>
                      <div className="p-4 space-y-2">
                        <label className="block text-xs font-medium text-[#A0A0A0]">Member Rules</label>
                        <textarea
                          rows={4}
                          maxLength={2000}
                          value={memberRules}
                          disabled={!perms.manage_community && !perms.manage_group_settings}
                          onChange={(e) => setMemberRules(e.target.value)}
                          placeholder="1. Be respectful&#10;2. No spam&#10;3. Stay on topic"
                          className="w-full p-3 rounded-[14px] bg-[#1E1E1E] border border-[#303030] text-sm text-white placeholder:text-[#A0A0A0]/60 resize-none focus:outline-none"
                        />
                      </div>
                      {developerMode && (
                        <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-[10px] uppercase tracking-wider text-[#A0A0A0]">Server ID</p>
                            <p className="font-mono text-xs text-white truncate">{effectiveGroup.id}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyText(effectiveGroup.id, 'server-id')}
                            className="h-9 px-3 rounded-[12px] bg-[#1E1E1E] border border-[#303030] text-white font-semibold text-xs cursor-pointer shrink-0"
                          >
                            {copiedCode === 'server-id' ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      )}
                      {(perms.manage_community || perms.manage_group_settings) && (
                        <div className="p-3.5">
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
                            className="w-full min-h-[44px] px-4 rounded-[16px] bg-white text-black text-sm font-bold cursor-pointer"
                          >
                            Save Community Settings
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 7. MODERATION & AUTOMOD */}
                {section === 'moderation' && (
                  <div className="space-y-5">
                    <div className="px-1">
                      <h3 className="font-display text-base font-bold text-white">
                        Moderation & AutoMod
                      </h3>
                      <p className="text-xs text-[#A0A0A0] mt-0.5 leading-relaxed">
                        Configure AutoMod filters, banned accounts, mutes, and reported messages.
                      </p>
                    </div>

                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={automodEnabled}
                        disabled={!perms.manage_automod && !perms.manage_group_settings}
                        onClick={() => setAutomodEnabled((v) => !v)}
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-[#1E1E1E] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <div>
                          <p className="text-sm font-medium text-white">Enable AutoMod</p>
                          <p className="text-[11px] text-[#A0A0A0] mt-0.5">Automatically screen blocked words</p>
                        </div>
                        <span
                          className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition-colors ${
                            automodEnabled ? 'bg-white justify-end' : 'bg-[#1E1E1E] border border-[#303030] justify-start'
                          }`}
                        >
                          <span className={`w-5 h-5 rounded-full ${automodEnabled ? 'bg-black' : 'bg-[#A0A0A0]'}`} />
                        </span>
                      </button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={automodAntiSpam}
                        disabled={!perms.manage_automod && !perms.manage_group_settings}
                        onClick={() => setAutomodAntiSpam((v) => !v)}
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-[#1E1E1E] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <div>
                          <p className="text-sm font-medium text-white">Anti-Spam Protection</p>
                          <p className="text-[11px] text-[#A0A0A0] mt-0.5">Throttle repeated rapid messages</p>
                        </div>
                        <span
                          className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition-colors ${
                            automodAntiSpam ? 'bg-white justify-end' : 'bg-[#1E1E1E] border border-[#303030] justify-start'
                          }`}
                        >
                          <span className={`w-5 h-5 rounded-full ${automodAntiSpam ? 'bg-black' : 'bg-[#A0A0A0]'}`} />
                        </span>
                      </button>
                      <div className="p-4 space-y-3">
                        <div>
                          <label className="block text-xs font-semibold text-[#A0A0A0] mb-1.5">
                            Blocked Words (comma separated)
                          </label>
                          <input
                            type="text"
                            value={automodBlockedWordsInput}
                            disabled={!perms.manage_automod && !perms.manage_group_settings}
                            onChange={(e) => setAutomodBlockedWordsInput(e.target.value)}
                            placeholder="spam, scam, phishing"
                            className="w-full min-h-[44px] px-3.5 rounded-[14px] bg-black border border-[#303030] text-sm text-white placeholder:text-[#A0A0A0]/60 focus:outline-none focus:border-white/40"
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
                            className="w-full min-h-[44px] px-4 rounded-[16px] bg-white hover:bg-neutral-200 text-black text-sm font-bold cursor-pointer disabled:opacity-50"
                          >
                            Save AutoMod
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-white px-1">
                        Banned Users ({bansList.length})
                      </p>
                      <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                        {bansList.length === 0 ? (
                          <p className="px-4 py-5 text-xs text-[#A0A0A0] text-center">
                            No banned users in this group.
                          </p>
                        ) : (
                          bansList.map((ban) => (
                            <div
                              key={ban.id}
                              className="px-4 py-3.5 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-white truncate">
                                  {ban.profile?.display_name || ban.user_id}
                                </p>
                                <p className="text-[11px] text-[#A0A0A0] truncate mt-0.5">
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
                                  className="h-9 px-3.5 rounded-full bg-[#1E1E1E] hover:bg-white border border-[#303030] text-xs font-semibold text-white hover:text-black cursor-pointer disabled:opacity-45 transition-colors"
                                >
                                  Unban
                                </button>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-white px-1">
                        Active Mutes ({mutedMembers.length})
                      </p>
                      <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                        {mutedMembers.length === 0 ? (
                          <p className="px-4 py-5 text-xs text-[#A0A0A0] text-center">
                            No members currently muted.
                          </p>
                        ) : (
                          mutedMembers.map((m) => (
                            <div
                              key={m.user_id}
                              className="px-4 py-3.5 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-white truncate">
                                  {m.profile?.display_name || 'Player'}
                                </p>
                                <p className="text-[11px] text-[#A0A0A0] truncate mt-0.5">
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
                                  className="h-9 px-3.5 rounded-full bg-[#1E1E1E] hover:bg-white border border-[#303030] text-xs font-semibold text-white hover:text-black cursor-pointer disabled:opacity-45 transition-colors"
                                >
                                  Unmute
                                </button>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-white px-1">
                        Reported Messages & Users ({reportsList.length})
                      </p>
                      <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                        {reportsList.length === 0 ? (
                          <p className="px-4 py-5 text-xs text-[#A0A0A0] text-center">
                            No reports queued for this group.
                          </p>
                        ) : (
                          reportsList.map((rep) => (
                            <div
                              key={rep.id}
                              className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-white truncate">
                                  {rep.reason}
                                </p>
                                <p className="text-[11px] text-[#A0A0A0] truncate mt-0.5">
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
                                  className="h-9 px-3.5 rounded-full bg-white hover:bg-neutral-200 text-black text-xs font-bold cursor-pointer disabled:opacity-45"
                                >
                                  Resolve
                                </button>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* 8. NOTIFICATIONS */}
                {section === 'notifications' && (
                  <div className="space-y-5">
                    <div className="px-1">
                      <h3 className="text-xs font-semibold text-white">
                        My Notification Level
                      </h3>
                      <p className="text-[11px] text-[#A0A0A0] mt-0.5">
                        Configure your personal alert preference for this server.
                      </p>
                    </div>

                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                      {(
                        [
                          { id: 'all', label: 'All Messages' },
                          { id: 'mentions', label: 'Mentions Only' },
                          { id: 'mute', label: 'Muted' },
                        ] as const
                      ).map((opt) => {
                        const selected = (myMember?.notify_level || 'all') === opt.id;
                        return (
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
                            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#1E1E1E]/60 cursor-pointer disabled:opacity-45"
                          >
                            <span className="text-sm font-medium text-white">{opt.label}</span>
                            <span
                              className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                selected ? 'border-white' : 'border-[#505050]'
                              }`}
                            >
                              {selected && <span className="w-2.5 h-2.5 rounded-full bg-white" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {perms.manage_group_settings && (
                      <div className="space-y-2">
                        <p className="px-1 text-xs font-semibold text-white">
                          Community Default Notifications
                        </p>
                        <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                            <span className="text-sm font-medium text-white shrink-0">Default Alerts</span>
                            <select
                              value={defaultNotifications}
                              onChange={(e) =>
                                setDefaultNotifications(e.target.value as 'all' | 'mentions' | 'none')
                              }
                              className="bg-transparent text-sm text-[#A0A0A0] text-right focus:outline-none cursor-pointer"
                            >
                              <option value="all" className="bg-[#151515] text-white">All Messages</option>
                              <option value="mentions" className="bg-[#151515] text-white">Mentions Only</option>
                              <option value="none" className="bg-[#151515] text-white">Muted by Default</option>
                            </select>
                          </div>
                          <label className="px-4 py-3.5 flex items-center justify-between gap-3 cursor-pointer">
                            <span className="text-sm font-medium text-white">Enable Group Voice Room</span>
                            <span className="relative inline-flex items-center shrink-0">
                              <input
                                type="checkbox"
                                checked={voiceEnabled}
                                onChange={(e) => setVoiceEnabled(e.target.checked)}
                                className="sr-only peer"
                              />
                              <span className="w-11 h-6 rounded-full bg-[#303030] peer-checked:bg-white transition-colors" />
                              <span className="absolute left-0.5 top-0.5 w-5 h-5 rounded-full bg-[#A0A0A0] peer-checked:bg-black peer-checked:translate-x-5 transition-transform" />
                            </span>
                          </label>
                          <div className="p-3.5">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() =>
                                void handlePatchSettings({
                                  default_notifications: defaultNotifications,
                                  voice_room_enabled: voiceEnabled,
                                })
                              }
                              className="w-full min-h-[44px] px-4 rounded-[16px] bg-white hover:bg-neutral-200 text-black text-sm font-bold cursor-pointer"
                            >
                              Save Notification Defaults
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* 9. PRIVACY & SECURITY */}
                {section === 'privacy' && (
                  <div className="space-y-5">
                    <div className="px-1">
                      <h3 className="text-xs font-semibold text-white">
                        Privacy, Discovery & Security
                      </h3>
                      <p className="text-[11px] text-[#A0A0A0] mt-0.5">
                        Control who can discover, request to join, and post in this community.
                      </p>
                    </div>

                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                      <label className={`px-4 py-3.5 flex items-center justify-between gap-3 ${perms.manage_group_settings ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}>
                        <div>
                          <p className="text-sm font-medium text-white">Public Community</p>
                          <p className="text-xs text-[#A0A0A0] mt-0.5">Allow non-members to find and join</p>
                        </div>
                        <span className="relative inline-flex items-center shrink-0">
                          <input
                            type="checkbox"
                            checked={isPublic}
                            disabled={!perms.manage_group_settings}
                            onChange={(e) => setIsPublic(e.target.checked)}
                            className="sr-only peer"
                          />
                          <span className="w-11 h-6 rounded-full bg-[#303030] peer-checked:bg-white transition-colors" />
                          <span className="absolute left-0.5 top-0.5 w-5 h-5 rounded-full bg-[#A0A0A0] peer-checked:bg-black peer-checked:translate-x-5 transition-transform" />
                        </span>
                      </label>

                      <label className={`px-4 py-3.5 flex items-center justify-between gap-3 ${perms.manage_group_settings ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}>
                        <div>
                          <p className="text-sm font-medium text-white">Show in Community Discovery</p>
                          <p className="text-xs text-[#A0A0A0] mt-0.5">Index this community in search & categories</p>
                        </div>
                        <span className="relative inline-flex items-center shrink-0">
                          <input
                            type="checkbox"
                            checked={discoverable}
                            disabled={!perms.manage_group_settings}
                            onChange={(e) => setDiscoverable(e.target.checked)}
                            className="sr-only peer"
                          />
                          <span className="w-11 h-6 rounded-full bg-[#303030] peer-checked:bg-white transition-colors" />
                          <span className="absolute left-0.5 top-0.5 w-5 h-5 rounded-full bg-[#A0A0A0] peer-checked:bg-black peer-checked:translate-x-5 transition-transform" />
                        </span>
                      </label>

                      <label className={`px-4 py-3.5 flex items-center justify-between gap-3 ${perms.manage_group_settings ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}>
                        <div>
                          <p className="text-sm font-medium text-white">Require Moderator Approval</p>
                          <p className="text-xs text-[#A0A0A0] mt-0.5">New applicants wait in the Join Request queue</p>
                        </div>
                        <span className="relative inline-flex items-center shrink-0">
                          <input
                            type="checkbox"
                            checked={requireApproval}
                            disabled={!perms.manage_group_settings}
                            onChange={(e) => {
                              setRequireApproval(e.target.checked);
                              if (e.target.checked) setPrivacyLevel('approval');
                            }}
                            className="sr-only peer"
                          />
                          <span className="w-11 h-6 rounded-full bg-[#303030] peer-checked:bg-white transition-colors" />
                          <span className="absolute left-0.5 top-0.5 w-5 h-5 rounded-full bg-[#A0A0A0] peer-checked:bg-black peer-checked:translate-x-5 transition-transform" />
                        </span>
                      </label>

                      <label className={`px-4 py-3.5 flex items-center justify-between gap-3 ${perms.manage_group_settings ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}>
                        <div>
                          <p className="text-sm font-medium text-white">Announcements-Only Mode</p>
                          <p className="text-xs text-[#A0A0A0] mt-0.5">Only Owner, Admin, Moderator & Staff can post</p>
                        </div>
                        <span className="relative inline-flex items-center shrink-0">
                          <input
                            type="checkbox"
                            checked={announcementsOnly}
                            disabled={!perms.manage_group_settings}
                            onChange={(e) => setAnnouncementsOnly(e.target.checked)}
                            className="sr-only peer"
                          />
                          <span className="w-11 h-6 rounded-full bg-[#303030] peer-checked:bg-white transition-colors" />
                          <span className="absolute left-0.5 top-0.5 w-5 h-5 rounded-full bg-[#A0A0A0] peer-checked:bg-black peer-checked:translate-x-5 transition-transform" />
                        </span>
                      </label>

                      <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                        <span className="text-sm font-medium text-white shrink-0">Access Mode</span>
                        <select
                          value={privacyLevel}
                          disabled={!perms.manage_group_settings}
                          onChange={(e) =>
                            setPrivacyLevel(e.target.value as 'open' | 'approval' | 'invite_only')
                          }
                          className="bg-transparent text-sm text-[#A0A0A0] text-right focus:outline-none disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <option value="open" className="bg-[#151515] text-white">Open Public</option>
                          <option value="approval" className="bg-[#151515] text-white">Approval Required</option>
                          <option value="invite_only" className="bg-[#151515] text-white">Invite-Only Private</option>
                        </select>
                      </div>

                      <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                        <span className="text-sm font-medium text-white shrink-0">Slowmode Cooldown</span>
                        <select
                          value={slowmodeSeconds}
                          disabled={!perms.manage_group_settings}
                          onChange={(e) => setSlowmodeSeconds(Number(e.target.value))}
                          className="bg-transparent text-sm text-[#A0A0A0] text-right focus:outline-none disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <option value={0} className="bg-[#151515] text-white">Off</option>
                          <option value={5} className="bg-[#151515] text-white">5 seconds</option>
                          <option value={15} className="bg-[#151515] text-white">15 seconds</option>
                          <option value={30} className="bg-[#151515] text-white">30 seconds</option>
                          <option value={60} className="bg-[#151515] text-white">1 minute</option>
                          <option value={300} className="bg-[#151515] text-white">5 minutes</option>
                        </select>
                      </div>
                    </div>

                    {!perms.manage_group_settings && (
                      <p className="text-xs text-[#A0A0A0] bg-[#151515] border border-[#303030] rounded-[18px] px-4 py-3">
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
                        className="w-full min-h-[46px] px-5 rounded-[18px] bg-white hover:bg-neutral-200 text-black text-sm font-bold cursor-pointer disabled:opacity-50"
                      >
                        {saving ? 'Saving...' : 'Save Privacy & Security'}
                      </button>
                    )}
                  </div>
                )}

                {/* 10. AUDIT LOG */}
                {section === 'audit' && (
                  <div className="space-y-4">
                    <div className="px-1 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="font-display text-base font-bold text-white">
                          Audit Log
                        </h3>
                        <p className="text-xs text-[#A0A0A0] mt-0.5">
                          Review recent moderation and settings activity.
                        </p>
                      </div>
                      <input
                        type="text"
                        value={auditFilter}
                        onChange={(e) => setAuditFilter(e.target.value)}
                        placeholder="Filter action or actor..."
                        className="min-h-[40px] px-3.5 rounded-[14px] bg-[#151515] border border-[#303030] text-xs text-white placeholder:text-[#A0A0A0]/60 focus:outline-none focus:border-white/40"
                      />
                    </div>

                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                      {!perms.view_audit_log ? (
                        <p className="px-4 py-6 text-xs text-[#A0A0A0] text-center">
                          You do not have permission to view this group&apos;s audit log.
                        </p>
                      ) : filteredAudits.length === 0 ? (
                        <p className="px-4 py-6 text-xs text-[#A0A0A0] text-center">
                          No audit log entries yet.
                        </p>
                      ) : (
                        filteredAudits.map((log) => (
                          <div
                            key={log.id}
                            className="px-4 py-3.5 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-white truncate">
                                {log.actor?.display_name || 'Member'} ·{' '}
                                {log.action.replace(/_/g, ' ')}
                              </p>
                              <p className="text-[11px] text-[#A0A0A0] truncate mt-0.5">
                                Target: {log.target_type}
                              </p>
                            </div>
                            <span className="text-[11px] font-mono-tabular text-[#A0A0A0] shrink-0">
                              {new Date(log.created_at).toLocaleString()}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {/* 11. DANGER ZONE */}
                {section === 'danger' && (
                  <div className="space-y-5">
                    <div className="px-1">
                      <h3 className="text-xs font-semibold text-white">
                        Danger Zone
                      </h3>
                      <p className="text-[11px] text-[#A0A0A0] mt-0.5">
                        Leave the community, transfer ownership, or permanently delete the server.
                      </p>
                    </div>

                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                      <div className="px-4 py-3.5">
                        <p className="text-sm font-medium text-white">Leave Group</p>
                        <p className="text-xs text-[#A0A0A0] mt-0.5">
                          {isOwner
                            ? 'You are the owner. Transfer ownership below or delete the group to leave.'
                            : 'You will no longer receive messages from this group.'}
                        </p>
                      </div>
                      <div className="p-3.5">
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
                          className="w-full min-h-[44px] px-4 rounded-[16px] bg-[#1E1E1E] border border-[#303030] text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                        >
                          <LogOut className="w-4 h-4" />
                          Leave Group
                        </button>
                      </div>
                    </div>

                    {isOwner && (
                      <>
                        <div className="space-y-2">
                          <p className="px-1 text-xs font-semibold text-white">Transfer Ownership</p>
                          <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                              <span className="text-sm font-medium text-white shrink-0">New Owner</span>
                              <select
                                value={transferTargetId}
                                onChange={(e) => setTransferTargetId(e.target.value)}
                                className="flex-1 min-w-0 bg-transparent text-sm text-[#A0A0A0] text-right focus:outline-none cursor-pointer"
                              >
                                <option value="" className="bg-[#151515] text-white">Select member...</option>
                                {members
                                  .filter((m) => m.user_id !== currentUserId)
                                  .map((m) => (
                                    <option key={m.user_id} value={m.user_id} className="bg-[#151515] text-white">
                                      {m.profile?.display_name || m.user_id} ({m.role})
                                    </option>
                                  ))}
                              </select>
                            </div>
                            <div className="p-3.5">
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
                                className="w-full min-h-[44px] px-4 rounded-[16px] bg-white text-black text-sm font-bold cursor-pointer disabled:opacity-45"
                              >
                                Transfer Ownership
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <p className="px-1 text-xs font-semibold text-white">Delete Group Permanently</p>
                          <div className="rounded-[20px] bg-[#151515] border border-white/25 divide-y divide-[#303030] overflow-hidden">
                            <div className="px-4 py-3.5">
                              <p className="text-xs text-[#A0A0A0]">
                                Type{' '}
                                <span className="font-mono-tabular text-white font-semibold">
                                  {effectiveGroup.name}
                                </span>{' '}
                                to confirm permanent deletion of all channels and messages.
                              </p>
                            </div>
                            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                              <span className="text-sm font-medium text-white shrink-0">Confirm Name</span>
                              <input
                                type="text"
                                value={deleteConfirmName}
                                onChange={(e) => setDeleteConfirmName(e.target.value)}
                                placeholder={effectiveGroup.name || 'Group name'}
                                className="flex-1 min-w-0 bg-transparent text-sm text-white text-right placeholder:text-[#A0A0A0]/60 focus:outline-none"
                              />
                            </div>
                            <div className="p-3.5">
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
                                className="w-full min-h-[44px] px-4 rounded-[16px] bg-white text-black text-sm font-bold cursor-pointer disabled:opacity-40"
                              >
                                Delete Group
                              </button>
                            </div>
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
                      <p className="text-xs text-[#A0A0A0] mt-0.5">
                        Built-in commands, invite links, and voice integration for this community.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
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
                            <p className="text-xs text-[#A0A0A0] mt-0.5">{item.desc}</p>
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
                      <p className="text-xs text-[#A0A0A0] mt-0.5">
                        Short uppercase badge displayed beside your community name.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] p-5 space-y-4">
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
                        className="w-full h-11 px-4 rounded-[14px] bg-[#1E1E1E] text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-white/40"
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
                      <p className="text-xs text-[#A0A0A0] mt-0.5">
                        Define the structure and visual preset used for this community.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] p-5 space-y-4">
                      <div>
                        <label className="block text-xs text-[#A0A0A0] mb-1.5">Community Template</label>
                        <select
                          value={serverTemplate}
                          disabled={!canEditCommunity}
                          onChange={(e) => setServerTemplate(e.target.value)}
                          className="w-full h-11 px-4 rounded-[14px] bg-[#1E1E1E] text-sm text-white"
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
                        <label className="block text-xs text-[#A0A0A0] mb-1.5">Theme Preset</label>
                        <select
                          value={themePreset}
                          disabled={!canEditCommunity}
                          onChange={(e) => setThemePreset(e.target.value)}
                          className="w-full h-11 px-4 rounded-[14px] bg-[#1E1E1E] text-sm text-white"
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
                  <div className="space-y-5">
                    <div className="px-1">
                      <h3 className="font-display text-base font-bold text-white">
                        {section === 'emoji' ? 'Custom Emoji' : 'Custom Stickers'}
                      </h3>
                      <p className="text-xs text-[#A0A0A0] mt-0.5 leading-relaxed">
                        Manage custom {section === 'emoji' ? 'emojis' : 'stickers'} available in this community.
                      </p>
                    </div>
                    {(isOwner || perms.manage_community || perms.edit_group_info) && (
                      <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                        <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                          <span className="text-sm font-medium text-white shrink-0">
                            {section === 'emoji' ? 'Emoji Name' : 'Sticker Name'}
                          </span>
                          <input
                            type="text"
                            value={newExprName}
                            onChange={(e) => setNewExprName(e.target.value)}
                            placeholder={section === 'emoji' ? 'e.g. wave' : 'e.g. gg'}
                            className="flex-1 min-w-0 bg-transparent text-sm text-white text-right placeholder:text-[#A0A0A0]/60 focus:outline-none"
                          />
                        </div>
                        <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                          <span className="text-sm font-medium text-white shrink-0">Image URL</span>
                          <input
                            type="url"
                            value={newExprUrl}
                            onChange={(e) => setNewExprUrl(e.target.value)}
                            placeholder="https://..."
                            className="flex-1 min-w-0 bg-transparent text-sm text-white text-right placeholder:text-[#A0A0A0]/60 focus:outline-none"
                          />
                        </div>
                        <div className="p-3.5">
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
                            className="w-full min-h-[44px] px-4 rounded-[16px] bg-white hover:bg-neutral-200 text-black text-sm font-bold cursor-pointer disabled:opacity-45"
                          >
                            + Add {section === 'emoji' ? 'Emoji' : 'Sticker'}
                          </button>
                        </div>
                      </div>
                    )}
                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] p-4">
                      {expressionsList.filter((e) => e.kind === (section === 'emoji' ? 'emoji' : 'sticker')).length === 0 ? (
                        <p className="text-xs text-[#A0A0A0] text-center py-4">
                          No custom {section === 'emoji' ? 'emojis' : 'stickers'} uploaded yet.
                        </p>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          {expressionsList
                            .filter((e) => e.kind === (section === 'emoji' ? 'emoji' : 'sticker'))
                            .map((expr) => (
                              <div
                                key={expr.id}
                                className="p-2.5 rounded-[16px] bg-[#1E1E1E] border border-[#303030] flex items-center gap-2.5"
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
                                    className="text-[#A0A0A0] hover:text-white cursor-pointer"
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
                      <p className="text-xs text-[#A0A0A0] mt-0.5">
                        Automatically filter spam, scams, and blocked terms before they disrupt chat.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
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
                          <p className="text-xs text-[#A0A0A0]">Screen messages for blocked words</p>
                        </div>
                        <span className={`w-12 h-7 rounded-full p-0.5 flex items-center transition-colors ${automodEnabled ? 'bg-white justify-end' : 'bg-[#1E1E1E] justify-start'}`}>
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
                          <p className="text-xs text-[#A0A0A0]">Throttle repeated rapid messages</p>
                        </div>
                        <span className={`w-12 h-7 rounded-full p-0.5 flex items-center transition-colors ${automodAntiSpam ? 'bg-white justify-end' : 'bg-[#1E1E1E] justify-start'}`}>
                          <span className={`w-6 h-6 rounded-full ${automodAntiSpam ? 'bg-black' : 'bg-neutral-400'}`} />
                        </span>
                      </button>
                      <div className="p-4 space-y-3">
                        <label className="block text-xs text-[#A0A0A0]">Blocked Words (comma separated)</label>
                        <input
                          type="text"
                          value={automodBlockedWordsInput}
                          disabled={!canManageAutoMod}
                          onChange={(e) => setAutomodBlockedWordsInput(e.target.value)}
                          placeholder="spam, scam, phishing"
                          className="w-full h-11 px-4 rounded-[14px] bg-[#1E1E1E] text-sm text-white placeholder:text-neutral-500"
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
                      <p className="text-xs text-[#A0A0A0] mt-0.5">
                        Review accounts currently banned from joining this community.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                      {bansList.length === 0 ? (
                        <p className="px-4 py-6 text-xs text-[#A0A0A0] text-center">
                          No banned users in this community.
                        </p>
                      ) : (
                        bansList.map((ban) => (
                          <div key={ban.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-white truncate">
                                {ban.profile?.display_name || ban.user_id}
                              </p>
                              <p className="text-xs text-[#A0A0A0] truncate mt-0.5">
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
                      <p className="text-xs text-[#A0A0A0] mt-0.5">
                        Guidelines displayed when members run /rules or join the community.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] p-5 space-y-4">
                      <textarea
                        rows={6}
                        maxLength={2000}
                        value={memberRules}
                        disabled={!canEditCommunity}
                        onChange={(e) => setMemberRules(e.target.value)}
                        placeholder={'1. Be respectful\n2. No spam\n3. Stay on topic'}
                        className="w-full p-4 rounded-[16px] bg-[#1E1E1E] text-sm text-white placeholder:text-neutral-500 resize-none"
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
                      <p className="text-xs text-[#A0A0A0] mt-0.5">
                        Greeting message shown to new members arriving in your community.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] p-5 space-y-4">
                      <textarea
                        rows={4}
                        maxLength={500}
                        value={welcomeMessage}
                        disabled={!canEditCommunity}
                        onChange={(e) => setWelcomeMessage(e.target.value)}
                        placeholder="Welcome to our community! Pick a channel to start chatting."
                        className="w-full p-4 rounded-[16px] bg-[#1E1E1E] text-sm text-white placeholder:text-neutral-500 resize-none"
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
                      <p className="text-xs text-[#A0A0A0] mt-0.5">
                        Control whether players can find and request to join this community.
                      </p>
                    </div>
                    <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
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
                          <p className="text-xs text-[#A0A0A0]">Allow open joining via invite or search</p>
                        </div>
                        <span className={`w-12 h-7 rounded-full p-0.5 flex items-center transition-colors ${isPublic ? 'bg-white justify-end' : 'bg-[#1E1E1E] justify-start'}`}>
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
                          <p className="text-xs text-[#A0A0A0]">List this community in the Discover tab</p>
                        </div>
                        <span className={`w-12 h-7 rounded-full p-0.5 flex items-center transition-colors ${discoverable ? 'bg-white justify-end' : 'bg-[#1E1E1E] justify-start'}`}>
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
                          <p className="text-xs text-[#A0A0A0]">Staff review new join requests</p>
                        </div>
                        <span className={`w-12 h-7 rounded-full p-0.5 flex items-center transition-colors ${requireApproval ? 'bg-white justify-end' : 'bg-[#1E1E1E] justify-start'}`}>
                          <span className={`w-6 h-6 rounded-full ${requireApproval ? 'bg-black' : 'bg-neutral-400'}`} />
                        </span>
                      </button>
                      <div className="p-4 space-y-3">
                        <label className="block text-xs text-[#A0A0A0]">Discovery Category</label>
                        <select
                          value={category}
                          disabled={!canEditCommunity}
                          onChange={(e) => setCategory(e.target.value)}
                          className="w-full h-11 px-4 rounded-[14px] bg-[#1E1E1E] text-sm text-white"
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
      <CompactHexColorPicker
        open={newRoleColorPickerOpen}
        value={isValidHexColor(newRoleColor) ? newRoleColor : '#FFFFFF'}
        previewName={newRoleName.trim() || 'New Role'}
        onClose={() => setNewRoleColorPickerOpen(false)}
        onSave={(hex) => setNewRoleColor(hex)}
      />
      <CompactHexColorPicker
        open={editRoleColorPickerOpen}
        value={isValidHexColor(editRoleColor) ? editRoleColor : '#FFFFFF'}
        previewName={editRoleName.trim() || 'Role'}
        onClose={() => setEditRoleColorPickerOpen(false)}
        onSave={(hex) => {
          setEditRoleColor(hex);
          setEditRoleDirty(true);
        }}
      />
    </AnimatePresence>
  );
};
