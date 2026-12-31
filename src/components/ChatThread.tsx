import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BadgeCheck,
  BarChart2,
  Bell,
  BellOff,
  CalendarDays,
  Camera,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FileText,
  Film,
  Flag,
  Forward,
  Hash,
  Headphones,
  HeadphoneOff,
  Image as ImageIcon,
  Link2,
  Loader2,
  Lock,
  Megaphone,
  Mic,
  MicOff,
  MoreVertical,
  Paperclip,
  Pencil,
  Phone,
  PhoneOff,
  Pin,
  Plus,
  Radio,
  RefreshCw,
  Reply,
  RotateCcw,
  Search,
  Send,
  Settings,
  Shield,
  Smile,
  SmilePlus,
  Sparkles,
  Square,
  Sticker,
  Trash2,
  Users,
  Video,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { CategoryChannelsView } from './CategoryChannelsView';
import { CategoryManagementPage } from './CategoryManagementPage';
import { ChannelDetailsPage } from './ChannelDetailsPage';
import { ChatMediaPicker, type MediaPickerTab } from './ChatMediaPicker';
import { ChatStreakModal, StreakFlameBadge } from './ChatStreakModal';
import { LoadingSpinner } from './LoadingSpinner';
import { MediaAssetRenderer } from './MediaAssetRenderer';
import { MemberProfilePanel } from './MemberProfilePanel';
import { ProfileTagBadge } from './ProfileTagBadge';
import { ServerIcon } from './ServerIcon';
import { ServerInviteCard } from './ServerInviteCard';
import { ServerTagBadge } from './ServerTagBadge';
import { RoleBadge, StaffTeamBadge, VerifiedMemberBadge } from './RoleBadge';
import { VoiceMessageBubble } from './VoiceMessageBubble';
import {
  ChatVideoMessage,
  type VideoFullscreenLaunchPayload,
} from './ChatVideoMessage';
import { VoiceRoomView } from './VoiceRoomView';
import { lazyWithRetry } from '../lib/lazyWithRetry';

const ReportModal = lazyWithRetry(() =>
  import('./ReportModal').then((m) => ({ default: m.ReportModal }))
);
const ServerInviteView = lazyWithRetry(() =>
  import('./ServerInviteView').then((m) => ({ default: m.ServerInviteView }))
);
const PollCard = lazyWithRetry(() =>
  import('./polls/PollCard').then((m) => ({ default: m.PollCard }))
);
const CreatePollModal = lazyWithRetry(() =>
  import('./polls/CreatePollModal').then((m) => ({ default: m.CreatePollModal }))
);
import { authApiFetch } from '../lib/authFetch';
import { isNativeAndroid, pickNativeImageAsFile } from '../lib/capacitorBridge';
import {
  extractInviteTokensFromText,
  isStandaloneInviteMessage,
} from '../lib/inviteLinks';
import {
  buildExpressionLookupMap,
  parseMessageExpressions,
  type ExpressionLookupItem,
} from '../lib/messageExpressions';
import { MultiFileUploadManager, type MultiUploadSnapshot } from '../lib/multiFileUpload';
import {
  computeServerBoostProgress,
  getEffectiveServerUploadLimitBytes,
} from '../lib/serverBoostConfig';
import { deriveMessageDeliveryStatus } from '../lib/realtimeMessaging';
import { formatBytes, formatClockTime, formatDuration, isSafeMediaUrl } from '../lib/validation';
import {
  revokeVoicePreviewUrl,
  startUnifiedVoiceRecording,
  type RecordedVoiceNote,
  type VoiceRecordingController,
} from '../lib/voiceRecorderBridge';
import {
  archiveGroupChannel,
  extractApiErrorMessage,
  fetchChannelDetails,
  fetchUserProfile,
  patchGroupMember,
  putChannelNotificationPref,
} from '../services/flickApi';
import { callManager } from '../lib/callManager';
import {
  APP_EVENTS,
  getChatBackground,
  type ChatBackgroundPref,
} from '../lib/appPreferences';
import { computeMessageSeenState } from '../lib/readReceipts';
import {
  resolveChannelPermissions,
  type ChannelPermissionOverrideRecord,
} from '../lib/channelPermissions';
import { isEveryoneRole } from '../lib/rolePermissions';
import type {
  ChannelNotifyLevel,
  ChatStreakState,
  Conversation,
  Friendship,
  GroupCategory,
  GroupChannel,
  GroupRoleDef,
  Message,
  Profile,
  ShardsStatePayload,
  VoiceParticipant,
} from '../types/flick';

const QUICK_REACTIONS = ['🔥', '❤️', '⚡', '🎮', '👑', '😂'];
const COMPOSER_EMOJIS = ['🔥', '🎮', '⚡', '🏆', '❤️', '😂', '💀', '👀', 'GG', '💯'];
const SLASH_COMMANDS = [
  { cmd: '/help', desc: 'Show all available community commands' },
  { cmd: '/invite', desc: 'Get this community invite code' },
  { cmd: '/profile', desc: 'Show community summary and your role' },
  { cmd: '/rules', desc: 'Display community member rules' },
  { cmd: '/poll Question | Option 1 | Option 2', desc: 'Post a community poll' },
  { cmd: '/announce ', desc: 'Post an official announcement (staff)' },
  { cmd: '/clear 10', desc: 'Clear recent messages (mod)' },
  { cmd: '/slowmode 15', desc: 'Set slowmode in seconds (admin)' },
  { cmd: '/memberinfo ', desc: 'Inspect a community member' },
];

interface ChatThreadProps {
  conversation: Conversation;
  currentUser: Profile;
  friendships?: Friendship[];
  messages: Message[];
  loadingMessages: boolean;
  hasMoreMessages: boolean;
  typingUsers: string[];
  voiceParticipants: VoiceParticipant[];
  inVoiceRoom: boolean;
  isMuted: boolean;
  isDeafened: boolean;
  isSpeaking: boolean;
  reducedMotion: boolean;
  shardsState?: ShardsStatePayload | null;
  onOpenShards?: () => void;
  channels?: GroupChannel[];
  categories?: GroupCategory[];
  groupRoles?: GroupRoleDef[];
  permissionOverrides?: ChannelPermissionOverrideRecord[];
  activeChannelId?: string | null;
  hideMutedChannels?: boolean;
  canManageSettings?: boolean;
  onToggleCategoryCollapsed?: (categoryId: string, nextCollapsed: boolean) => void;
  onSelectChannel?: (channelId: string) => void;
  onManageChannelPermissions?: (channel: GroupChannel) => void;
  onManageCategoryPermissions?: (category: GroupCategory) => void;
  onDuplicateChannel?: (channel: GroupChannel) => Promise<void> | void;
  onDeleteChannel?: (channel: GroupChannel) => Promise<void> | void;
  onSyncCategoryPermissions?: (category: GroupCategory) => Promise<void> | void;
  onDeleteCategory?: (category: GroupCategory) => Promise<void> | void;
  onMoveCategory?: (categoryId: string, direction: 'up' | 'down') => Promise<void> | void;
  onMoveChannel?: (channelId: string, direction: 'up' | 'down') => Promise<void> | void;
  onOpenCommunityOverview?: () => void;
  onOpenCommunityEvents?: () => void;
  onBoostCommunity?: () => Promise<void> | void;
  onCopyInviteLink?: () => void;
  onCreateChannel?: () => void;
  onCreateCategory?: () => void;
  onRefreshChannels?: () => Promise<void> | void;
  onExecuteCommand?: (command: string, channelId?: string | null) => Promise<{ message: string; clearedIds?: string[] } | void>;
  onBack?: () => void;
  onLoadOlder: () => Promise<void>;
  onSendMessage: (params: {
    content: string;
    messageType?: 'text' | 'announcement' | 'gif' | 'sticker';
    mediaUrl?: string | null;
    mediaTitle?: string | null;
    replyToId?: string | null;
    attachmentFile?: File | null;
    onUploadProgress?: (percent: number) => void;
    voiceBlob?: { file: File; durationSeconds: number; waveformPeaks?: number[] } | null;
    channelId?: string | null;
  }) => Promise<void>;
  onRetryMessage?: (message: Message) => Promise<void>;
  onEditMessage: (messageId: string, newContent: string) => Promise<void>;
  onDeleteMessage: (messageId: string) => Promise<void>;
  onToggleReaction: (messageId: string, emoji: string) => Promise<void>;
  onTogglePinMessage?: (messageId: string) => Promise<void>;
  onForwardMessage?: (message: Message) => void;
  onReportMessage?: (message: Message, reason: string) => Promise<void>;
  onTypingSignal: () => void;
  onOpenProfile: (profile: Profile) => void;
  onStartDm?: (userId: string) => Promise<void>;
  onOpenConversation?: (conversationId: string) => void;
  onSendFriendRequest?: (userId: string) => Promise<void>;
  onOpenGroupSettings: (initialSection?: 'menu' | 'overview' | 'channels' | 'roles' | 'members' | 'permissions' | 'invites' | 'boost' | 'moderation') => void;
  activeVoiceChannelId?: string | null;
  isJoiningVoice?: boolean;
  isVoiceScreenSharing?: boolean;
  localVoiceScreenStream?: MediaStream | null;
  remoteVoiceScreenShare?: { userId: string; userName: string; stream: MediaStream } | null;
  voicePeerStates?: Record<string, 'connecting' | 'connected'>;
  voiceError?: string | null;
  onJoinVoice: (channelId?: string | null) => Promise<void>;
  onLeaveVoice: () => Promise<void>;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onToggleVoiceScreenShare?: () => Promise<void>;
  onDismissVoiceError?: () => void;
  registerGroupBackHandler?: (fn: (() => boolean) | null) => void;
  onPreviewMedia: (url: string, alt: string) => void;
  onOpenFullscreenVideo?: (payload: VideoFullscreenLaunchPayload) => void;
  isVisible?: boolean;
  chatStreak?: ChatStreakState | null;
  onMessagesViewed?: (messageIds: string[]) => void;
}

function channelIcon(ch: GroupChannel) {
  switch (ch.channel_type) {
    case 'announcement':
      return <Megaphone className="w-3.5 h-3.5 shrink-0" />;
    case 'media':
      return <ImageIcon className="w-3.5 h-3.5 shrink-0" />;
    case 'memes':
      return <SmilePlus className="w-3.5 h-3.5 shrink-0" />;
    case 'staff':
      return <Lock className="w-3.5 h-3.5 shrink-0" />;
    case 'voice':
      return <Volume2 className="w-3.5 h-3.5 shrink-0" />;
    default:
      return <Hash className="w-3.5 h-3.5 shrink-0" />;
  }
}

export const ChatThread: React.FC<ChatThreadProps> = ({
  conversation,
  currentUser,
  friendships = [],
  messages,
  loadingMessages,
  hasMoreMessages,
  typingUsers,
  voiceParticipants,
  inVoiceRoom,
  isMuted,
  isDeafened,
  isSpeaking,
  reducedMotion,
  shardsState,
  onOpenShards,
  channels: rawChannels = [],
  categories: rawCategories = [],
  groupRoles = [],
  permissionOverrides = [],
  activeChannelId = null,
  hideMutedChannels = false,
  canManageSettings,
  onToggleCategoryCollapsed,
  onSelectChannel,
  onManageChannelPermissions,
  onManageCategoryPermissions,
  onDuplicateChannel,
  onDeleteChannel,
  onSyncCategoryPermissions,
  onDeleteCategory,
  onMoveCategory,
  onMoveChannel,
  onOpenCommunityOverview,
  onOpenCommunityEvents,
  onBoostCommunity,
  onCopyInviteLink,
  onCreateChannel,
  onCreateCategory,
  onRefreshChannels,
  onExecuteCommand,
  onBack,
  onLoadOlder,
  onSendMessage,
  onRetryMessage,
  onEditMessage,
  onDeleteMessage,
  onToggleReaction,
  onTogglePinMessage,
  onForwardMessage,
  onReportMessage,
  onTypingSignal,
  onOpenProfile,
  onStartDm,
  onOpenConversation,
  onSendFriendRequest,
  onOpenGroupSettings,
  activeVoiceChannelId = null,
  isJoiningVoice = false,
  isVoiceScreenSharing = false,
  localVoiceScreenStream = null,
  remoteVoiceScreenShare = null,
  voicePeerStates = {},
  voiceError = null,
  onJoinVoice,
  onLeaveVoice,
  onToggleMute,
  onToggleDeafen,
  onToggleVoiceScreenShare,
  onDismissVoiceError,
  registerGroupBackHandler,
  onPreviewMedia,
  onOpenFullscreenVideo,
  isVisible = true,
  chatStreak = null,
  onMessagesViewed,
}) => {
  const [draft, setDraft] = useState('');
  const [streakModalOpen, setStreakModalOpen] = useState(false);
  const [channelDetailsOpen, setChannelDetailsOpen] = useState(false);
  const [channelDetailsHasSubModal, setChannelDetailsHasSubModal] = useState(false);
  const [selectedMemberUserId, setSelectedMemberUserId] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const [attachmentPreview, setAttachmentPreview] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const uploadManagerRef = useRef<MultiFileUploadManager | null>(null);
  if (!uploadManagerRef.current) {
    uploadManagerRef.current = new MultiFileUploadManager();
  }
  const [uploadSnapshot, setUploadSnapshot] = useState<MultiUploadSnapshot>(() =>
    uploadManagerRef.current!.getSnapshot()
  );
  const [sendError, setSendError] = useState<string | null>(null);
  const [pinsOpen, setPinsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [mediaPickerTab, setMediaPickerTab] = useState<MediaPickerTab>('gif');
  const [isAnnouncement, setIsAnnouncement] = useState(false);
  const [reactionPickerMsgId, setReactionPickerMsgId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [reportingMsg, setReportingMsg] = useState<Message | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [groupReportTarget, setGroupReportTarget] = useState<{
    targetType: 'message' | 'channel' | 'group';
    targetLabel: string;
    targetUserId?: string | null;
    targetMessageId?: string | null;
    targetChannelId?: string | null;
  } | null>(null);
  const [channelNotifyMap, setChannelNotifyMap] = useState<Record<string, ChannelNotifyLevel>>(() => {
    try {
      const raw = localStorage.getItem(`flick_ch_notify_${conversation.id}`);
      return raw ? (JSON.parse(raw) as Record<string, ChannelNotifyLevel>) : {};
    } catch {
      return {};
    }
  });
  const [showHiddenMuted, setShowHiddenMuted] = useState(false);
  const [channelNotifyMenuOpen, setChannelNotifyMenuOpen] = useState(false);
  const [savingChannelNotify, setSavingChannelNotify] = useState(false);
  const [inactiveWarningDismissed, setInactiveWarningDismissed] = useState<Record<string, boolean>>({});
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false);
  const [createPollOpen, setCreatePollOpen] = useState(false);
  const [chatBg, setChatBg] = useState<ChatBackgroundPref>(() => getChatBackground());

  useEffect(() => {
    const sync = () => setChatBg(getChatBackground());
    window.addEventListener(APP_EVENTS.chatBackgroundChange, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(APP_EVENTS.chatBackgroundChange, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const [callMenuOpen, setCallMenuOpen] = useState(false);
  const [activeActionMsg, setActiveActionMsg] = useState<Message | null>(null);

  // Voice Note Recorder
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordingBars, setRecordingBars] = useState<number[]>(() =>
    Array.from({ length: 16 }, () => 0.2)
  );
  const [recordedVoice, setRecordedVoice] = useState<RecordedVoiceNote | null>(null);
  const recordingControllerRef = useRef<VoiceRecordingController | null>(null);
  const recordedVoiceUrlRef = useRef<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const onMessagesViewedRef = useRef(onMessagesViewed);
  onMessagesViewedRef.current = onMessagesViewed;

  const isGroup = conversation.type === 'group';
  const isPrivateDm = !isGroup;
  const myMember = conversation.members?.find((m) => m.user_id === currentUser.id);
  const effectiveGroupRoles = useMemo<GroupRoleDef[]>(
    () => (groupRoles.length > 0 ? groupRoles : conversation.roles ?? []),
    [groupRoles, conversation.roles]
  );

  const isGroupOwner =
    isGroup && (myMember?.role === 'owner' || conversation.created_by === currentUser.id);

  const combinedRoleContext = useMemo(() => {
    const roleSlugs: string[] = [];
    const merged: Record<string, boolean> = {};

    if (!isGroup) {
      return { roleSlugs, merged };
    }

    const everyoneRole = effectiveGroupRoles.find((r) => isEveryoneRole(r)) ?? null;
    if (everyoneRole) {
      roleSlugs.push(everyoneRole.slug);
      roleSlugs.push('everyone');
      for (const [k, v] of Object.entries(everyoneRole.permissions ?? {})) {
        if (typeof v === 'boolean') merged[k] = v;
      }
    } else {
      roleSlugs.push('everyone');
    }

    const systemSlug = myMember?.role ?? 'member';
    roleSlugs.push(systemSlug);

    const roleById = new Map(effectiveGroupRoles.map((r) => [r.id, r]));
    const assignedRoles: GroupRoleDef[] = [];

    const sysRoleRow = effectiveGroupRoles.find((r) => r.slug === systemSlug);
    if (sysRoleRow && !isEveryoneRole(sysRoleRow)) assignedRoles.push(sysRoleRow);

    if (myMember?.custom_role_id) {
      const cr = roleById.get(myMember.custom_role_id);
      if (cr && !assignedRoles.some((x) => x.id === cr.id)) assignedRoles.push(cr);
    }

    if (Array.isArray(myMember?.additional_role_ids)) {
      for (const rid of myMember.additional_role_ids) {
        const extra = roleById.get(rid);
        if (extra && !assignedRoles.some((x) => x.id === extra.id)) assignedRoles.push(extra);
      }
    }

    for (const r of assignedRoles) {
      if (r.slug && !roleSlugs.includes(r.slug)) roleSlugs.push(r.slug);
      for (const [k, v] of Object.entries(r.permissions ?? {})) {
        if (v === true) merged[k] = true;
      }
    }

    if (isGroupOwner || merged.administrator) {
      merged.administrator = true;
    }

    return { roleSlugs, merged };
  }, [isGroup, effectiveGroupRoles, myMember, isGroupOwner]);

  const isAdminBypass = Boolean(isGroupOwner || combinedRoleContext.merged.administrator);
  const isStaff =
    isAdminBypass ||
    myMember?.role === 'admin' ||
    myMember?.role === 'moderator' ||
    myMember?.role === 'staff';
  const canDeleteOthers =
    isAdminBypass ||
    myMember?.role === 'admin' ||
    myMember?.role === 'moderator' ||
    Boolean(combinedRoleContext.merged.delete_messages) ||
    Boolean(combinedRoleContext.merged.manage_messages);
  const canPostAnnouncements =
    isStaff ||
    Boolean(myMember?.can_post_announcements) ||
    Boolean(combinedRoleContext.merged.manage_announcements);
  const canManageRolesInGroup =
    isGroup &&
    (isAdminBypass ||
      Boolean(combinedRoleContext.merged.manage_roles) ||
      Boolean(combinedRoleContext.merged.manage_group_settings));
  const showSettingsButton =
    isGroup &&
    (typeof canManageSettings === 'boolean'
      ? canManageSettings || isAdminBypass
      : isStaff || conversation.created_by === currentUser.id || canManageRolesInGroup);

  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem('flick_collapsed_cats_v1');
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });
  const [commandNotice, setCommandNotice] = useState<string | null>(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [selectedVoiceChannelId, setSelectedVoiceChannelId] = useState<string | null>(null);
  const [groupView, setGroupView] = useState<
    'sidebar' | 'categoryChannels' | 'categoryManage' | 'channel' | 'voiceRoom' | 'invite'
  >('sidebar');
  const [refreshingChannels, setRefreshingChannels] = useState(false);
  const [contextMenuTarget, setContextMenuTarget] = useState<
    { type: 'category'; cat: GroupCategory } | { type: 'channel'; ch: GroupChannel } | null
  >(null);

  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);

  const clearCategoryLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  };

  useEffect(() => clearCategoryLongPress, []);

  useEffect(() => {
    setSelectedCategoryId(null);
    setSelectedVoiceChannelId(null);
    setGroupView('sidebar');
    setContextMenuTarget(null);
    setChannelDetailsOpen(false);
    setSelectedMemberUserId(null);
    setChannelNotifyMenuOpen(false);
    setShowHiddenMuted(false);
    try {
      const raw = localStorage.getItem(`flick_ch_notify_${conversation.id}`);
      setChannelNotifyMap(raw ? (JSON.parse(raw) as Record<string, ChannelNotifyLevel>) : {});
    } catch {
      setChannelNotifyMap({});
    }
  }, [conversation.id]);

  useEffect(() => {
    if (inVoiceRoom && activeVoiceChannelId && !selectedVoiceChannelId) {
      setSelectedVoiceChannelId(activeVoiceChannelId);
    }
  }, [inVoiceRoom, activeVoiceChannelId, selectedVoiceChannelId]);

  useEffect(() => {
    if (!isGroup || !registerGroupBackHandler) return;
    registerGroupBackHandler(() => {
      if (selectedMemberUserId) {
        setSelectedMemberUserId(null);
        return true;
      }
      if (channelDetailsOpen && !channelDetailsHasSubModal) {
        setChannelDetailsOpen(false);
        return true;
      }
      if (channelDetailsOpen) {
        return true;
      }
      if (groupView !== 'sidebar') {
        setSelectedCategoryId(null);
        setGroupView('sidebar');
        return true;
      }
      return false;
    });
    return () => registerGroupBackHandler(null);
  }, [
    isGroup,
    groupView,
    selectedMemberUserId,
    channelDetailsOpen,
    channelDetailsHasSubModal,
    registerGroupBackHandler,
  ]);

  const channels = useMemo(() => {
    const seen = new Set<string>();
    return rawChannels.filter((c) => {
      if (!c?.id || seen.has(c.id)) return false;
      seen.add(c.id);
      return true;
    });
  }, [rawChannels]);

  const categories = useMemo(() => {
    const seen = new Set<string>();
    return rawCategories.filter((c) => {
      if (!c?.id || seen.has(c.id)) return false;
      seen.add(c.id);
      return true;
    });
  }, [rawCategories]);

  const selectedCategory = useMemo(
    () => (selectedCategoryId ? categories.find((c) => c.id === selectedCategoryId) ?? null : null),
    [categories, selectedCategoryId]
  );

  useEffect(() => {
    if (selectedCategoryId && !categories.some((c) => c.id === selectedCategoryId)) {
      setSelectedCategoryId(null);
      setGroupView((prev) =>
        prev === 'categoryChannels' || prev === 'categoryManage' ? 'sidebar' : prev
      );
    }
  }, [categories, selectedCategoryId]);

  const openCategoryChannelsView = (cat: GroupCategory) => {
    setContextMenuTarget(null);
    setSelectedCategoryId(cat.id);
    setGroupView('categoryChannels');
  };

  const openCategoryManagePage = (cat: GroupCategory) => {
    if (!showSettingsButton) return;
    setContextMenuTarget(null);
    setSelectedCategoryId(cat.id);
    setGroupView('categoryManage');
  };

  const openChannelView = (ch: GroupChannel) => {
    setContextMenuTarget(null);
    setSelectedCategoryId(null);
    if (ch.channel_type === 'voice') {
      setSelectedVoiceChannelId(ch.id);
      setGroupView('voiceRoom');
    } else {
      onSelectChannel?.(ch.id);
      setGroupView('channel');
    }
  };

  useEffect(() => {
    if (!contextMenuTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenuTarget(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [contextMenuTarget]);

  const isCategoryCollapsed = (cat: GroupCategory): boolean => {
    if (Object.prototype.hasOwnProperty.call(collapsedCategories, cat.id)) {
      return Boolean(collapsedCategories[cat.id]);
    }
    return Boolean(cat.is_collapsed_default ?? cat.is_collapsed ?? false);
  };

  const toggleCategoryCollapsed = (cat: GroupCategory) => {
    const next = !isCategoryCollapsed(cat);
    setCollapsedCategories((prev) => {
      const updated = { ...prev, [cat.id]: next };
      try {
        localStorage.setItem('flick_collapsed_cats_v1', JSON.stringify(updated));
      } catch {
        // ignore storage quota errors
      }
      return updated;
    });
    onToggleCategoryCollapsed?.(cat.id, next);
  };

  const uniqueVoiceParticipants = useMemo(() => {
    const seen = new Set<string>();
    return voiceParticipants.filter((vp) => {
      if (!vp?.user_id || seen.has(vp.user_id)) return false;
      seen.add(vp.user_id);
      return true;
    });
  }, [voiceParticipants]);

  const effectiveHideMuted = Boolean(hideMutedChannels || myMember?.hide_muted_channels);

  const mutedHiddenChannels = useMemo(() => {
    if (!isGroup || !effectiveHideMuted) return [];
    return channels.filter((c) => channelNotifyMap[c.id] === 'mute');
  }, [isGroup, effectiveHideMuted, channels, channelNotifyMap]);

  const groupChannels = useMemo(() => {
    if (!isGroup) return [];
    if (!effectiveHideMuted) return channels;
    return channels.filter((c) => channelNotifyMap[c.id] !== 'mute');
  }, [isGroup, channels, effectiveHideMuted, channelNotifyMap]);

  const activeChannel =
    channels.find((c) => c.id === activeChannelId) ??
    groupChannels.find((c) => c.channel_type !== 'voice') ??
    channels.find((c) => c.channel_type !== 'voice') ??
    null;

  useEffect(() => {
    if (!isGroup || !activeChannel?.id) return;
    let active = true;
    void fetchChannelDetails(conversation.id, activeChannel.id, {
      tab: 'members',
      limit: 1,
      offset: 0,
    })
      .then((res) => {
        if (!active || !res?.overview?.my_notify_level) return;
        const level = res.overview.my_notify_level;
        setChannelNotifyMap((prev) => {
          if (prev[activeChannel.id] === level) return prev;
          const next = { ...prev, [activeChannel.id]: level };
          try {
            localStorage.setItem(`flick_ch_notify_${conversation.id}`, JSON.stringify(next));
          } catch {
            // ignore storage errors
          }
          return next;
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isGroup, conversation.id, activeChannel?.id]);

  const handleSetChannelNotify = async (
    channelId: string,
    nextVal: ChannelNotifyLevel | { action: 'unmute' }
  ) => {
    setSavingChannelNotify(true);
    try {
      const res = await putChannelNotificationPref(conversation.id, channelId, nextVal);
      setChannelNotifyMap((prev) => {
        const next = { ...prev, [channelId]: res.notify_level };
        try {
          localStorage.setItem(`flick_ch_notify_${conversation.id}`, JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
        return next;
      });
      setChannelNotifyMenuOpen(false);
    } catch (err) {
      setSendError(extractApiErrorMessage(err, 'Unable to update channel notifications.'));
    } finally {
      setSavingChannelNotify(false);
    }
  };

  const activeCategory = useMemo(
    () =>
      activeChannel?.category_id
        ? categories.find((cat) => cat.id === activeChannel.category_id) ?? null
        : null,
    [categories, activeChannel?.category_id]
  );

  const effectiveChannelPerms = useMemo(() => {
    if (!isGroup) {
      return {
        view_channel: true,
        send_messages: true,
        read_message_history: true,
        attach_files: true,
        send_gifs: true,
        use_stickers: true,
        manage_messages: false,
        create_threads: true,
        create_polls: true,
        manage_channel: false,
        connect_voice: true,
        speak_voice: true,
        manage_permissions: false,
      };
    }
    return resolveChannelPermissions({
      isOwner: isGroupOwner,
      userId: currentUser.id,
      roleSlugs: combinedRoleContext.roleSlugs,
      rolePermissions: combinedRoleContext.merged,
      channel: activeChannel,
      category: activeCategory,
      overrides: permissionOverrides,
    }).permissions;
  }, [
    isGroup,
    isGroupOwner,
    currentUser.id,
    combinedRoleContext,
    activeChannel,
    activeCategory,
    permissionOverrides,
  ]);

  const isMutedMember = Boolean(
    myMember?.muted_until && new Date(myMember.muted_until).getTime() > Date.now()
  );
  const blockedByAnnouncementsOnly =
    isGroup &&
    !isAdminBypass &&
    ((conversation.announcements_only && !canPostAnnouncements) ||
      (Boolean(activeChannel?.is_readonly) && !canPostAnnouncements));
  const blockedByArchivedChannel = isGroup && Boolean(activeChannel?.is_archived);
  const blockedByChannelPermission =
    isGroup && !isMutedMember && !effectiveChannelPerms.send_messages;
  const canSendInChannel =
    !isMutedMember &&
    !blockedByArchivedChannel &&
    !blockedByAnnouncementsOnly &&
    !blockedByChannelPermission;
  const activeChannelNotifyLevel: ChannelNotifyLevel =
    (activeChannel ? channelNotifyMap[activeChannel.id] : undefined) || 'all';
  const inactiveWarningText = useMemo(() => {
    if (!isGroup || !activeChannel || activeChannel.is_archived) return null;
    const thresholdSec = Number(conversation.inactive_warning_seconds ?? 0);
    if (!thresholdSec || thresholdSec <= 0) return null;
    if (inactiveWarningDismissed[activeChannel.id]) return null;
    const latestMsgTs = messages.reduce((max, m) => {
      const ts = new Date(m.created_at).getTime();
      return Number.isFinite(ts) && ts > max ? ts : max;
    }, 0);
    const channelTs = activeChannel.last_activity_at
      ? new Date(activeChannel.last_activity_at).getTime()
      : new Date(activeChannel.created_at).getTime();
    const lastActiveMs = Math.max(latestMsgTs, Number.isFinite(channelTs) ? channelTs : 0);
    if (!lastActiveMs) return null;
    const elapsedSec = Math.floor((Date.now() - lastActiveMs) / 1000);
    if (elapsedSec < thresholdSec) return null;
    const mins = Math.floor(elapsedSec / 60);
    const hrs = Math.floor(mins / 60);
    const days = Math.floor(hrs / 24);
    const span =
      days >= 1
        ? `${days}d`
        : hrs >= 1
        ? `${hrs}h`
        : `${Math.max(1, mins)}m`;
    return `This channel has been inactive for ${span}.`;
  }, [
    isGroup,
    activeChannel,
    conversation.inactive_warning_seconds,
    inactiveWarningDismissed,
    messages,
  ]);
  const mentionAutocompleteItems = useMemo(() => {
    if (!isGroup) return [];
    const match = draft.match(/(?:^|\s)@([^\s@]{0,32})$/);
    if (!match) return [];
    const query = (match[1] || '').toLowerCase();
    const canMentionProtected =
      isAdminBypass || Boolean(combinedRoleContext.merged.mention_everyone);

    const items: Array<{
      id: string;
      kind: 'role' | 'everyone' | 'member';
      label: string;
      insertText: string;
      subtitle: string;
      color?: string | null;
    }> = [];

    if (canMentionProtected && ('everyone'.includes(query) || !query)) {
      items.push({
        id: 'mention-everyone',
        kind: 'everyone',
        label: '@everyone',
        insertText: '@everyone ',
        subtitle: 'Notify all channel members',
      });
    }

    for (const r of effectiveGroupRoles) {
      if (isEveryoneRole(r)) continue;
      if (r.allow_mention === false && !canMentionProtected) continue;
      if (query && !r.name.toLowerCase().includes(query) && !r.slug.toLowerCase().includes(query)) {
        continue;
      }
      items.push({
        id: `role-${r.id}`,
        kind: 'role',
        label: `@${r.name}`,
        insertText: `@${r.name} `,
        subtitle: r.allow_mention === false ? 'Role (admin override)' : 'Mention role',
        color: r.color,
      });
    }

    for (const m of conversation.members ?? []) {
      if (m.user_id === currentUser.id) continue;
      const uname = m.profile?.username || '';
      const dname = m.nickname || m.profile?.display_name || uname || 'Member';
      if (
        query &&
        !dname.toLowerCase().includes(query) &&
        !uname.toLowerCase().includes(query)
      ) {
        continue;
      }
      const handle = uname || dname.replace(/\s+/g, '');
      items.push({
        id: `member-${m.user_id}`,
        kind: 'member',
        label: dname,
        insertText: `@${handle} `,
        subtitle: uname ? `@${uname}` : 'Member',
      });
    }

    return items.slice(0, 8);
  }, [
    isGroup,
    draft,
    isAdminBypass,
    combinedRoleContext.merged.mention_everyone,
    effectiveGroupRoles,
    conversation.members,
    currentUser.id,
  ]);
  const canAttachFiles = !isGroup || (canSendInChannel && effectiveChannelPerms.attach_files);
  const canSendGifs = !isGroup || (canSendInChannel && effectiveChannelPerms.send_gifs);
  const canUseStickers = !isGroup || (canSendInChannel && effectiveChannelPerms.use_stickers);
  const canCreatePolls = !isGroup || (canSendInChannel && effectiveChannelPerms.create_polls !== false);
  const canRecordVoice = canAttachFiles;
  const canOpenAttachmentMenu = canAttachFiles || canSendGifs || canUseStickers || canCreatePolls;
  const canUseMediaPicker = !isGroup || (canSendInChannel && (canSendGifs || canUseStickers || combinedRoleContext.merged.use_emojis !== false));

  const initialPeer = useMemo(() => {
    if (isGroup) return null;
    if (conversation.peer) return conversation.peer;
    const memberWithProfile = conversation.members?.find(
      (m) => m.user_id !== currentUser.id && m.profile
    )?.profile;
    if (memberWithProfile) return memberWithProfile;
    const otherId = conversation.members?.find((m) => m.user_id !== currentUser.id)?.user_id;
    if (otherId && friendships) {
      const match = friendships.find(
        (f) => (f.requester_id === otherId || f.addressee_id === otherId) && f.peer
      )?.peer;
      if (match) return match;
    }
    return null;
  }, [isGroup, conversation.peer, conversation.members, currentUser.id, friendships]);

  const [resolvedPeer, setResolvedPeer] = useState<Profile | null>(initialPeer);
  const [loadingPeer, setLoadingPeer] = useState<boolean>(!isGroup && !initialPeer);

  useEffect(() => {
    if (isGroup) {
      setResolvedPeer(null);
      setLoadingPeer(false);
      return;
    }

    if (conversation.peer) {
      setResolvedPeer(conversation.peer);
      setLoadingPeer(false);
      return;
    }

    const memberProfile = conversation.members?.find(
      (m) => m.user_id !== currentUser.id && m.profile
    )?.profile;
    if (memberProfile) {
      setResolvedPeer(memberProfile);
      setLoadingPeer(false);
      return;
    }

    const otherMemberId = conversation.members?.find((m) => m.user_id !== currentUser.id)?.user_id;
    if (otherMemberId && friendships) {
      const friendMatch = friendships.find(
        (f) => (f.requester_id === otherMemberId || f.addressee_id === otherMemberId) && f.peer
      )?.peer;
      if (friendMatch) {
        setResolvedPeer(friendMatch);
        setLoadingPeer(false);
        return;
      }
    }

    if (!otherMemberId) {
      setLoadingPeer(false);
      return;
    }

    let active = true;
    setLoadingPeer(true);
    fetchUserProfile(otherMemberId)
      .then((p) => {
        if (!active) return;
        if (p) setResolvedPeer(p);
      })
      .finally(() => {
        if (active) setLoadingPeer(false);
      });

    return () => {
      active = false;
    };
  }, [conversation.id, conversation.peer, conversation.members, isGroup, currentUser.id, friendships]);

  const effectivePeer = resolvedPeer ?? conversation.peer ?? null;

  // Load server/DM custom expressions and refresh live when updated in settings
  const [threadExpressions, setThreadExpressions] = useState<ExpressionLookupItem[]>([]);
  useEffect(() => {
    let active = true;
    const loadExpressions = () => {
      const endpoint = isGroup
        ? `/api/groups/${encodeURIComponent(conversation.id)}/expressions`
        : '/api/expressions/available-for-dm';
      authApiFetch(endpoint)
        .then(async (res) => {
          if (!res.ok || !active) return;
          const json = (await res.json().catch(() => ({}))) as {
            expressions?: Array<{
              id?: string;
              name?: string | null;
              kind?: string | null;
              url?: string | null;
              media_url?: string | null;
              thumbnail_url?: string | null;
            }>;
          };
          if (!active) return;
          const items = Array.isArray(json.expressions) ? json.expressions : [];
          const map = buildExpressionLookupMap(items);
          setThreadExpressions(Array.from(map.values()));
        })
        .catch(() => {
          // Keep existing state safely on transient failure
        });
    };
    loadExpressions();
    const onExpressionsUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<{ groupId?: string }>).detail;
      if (!isGroup || !detail?.groupId || detail.groupId === conversation.id) {
        loadExpressions();
      }
    };
    window.addEventListener(APP_EVENTS.expressionsUpdated, onExpressionsUpdated);
    return () => {
      active = false;
      window.removeEventListener(APP_EVENTS.expressionsUpdated, onExpressionsUpdated);
    };
  }, [conversation.id, isGroup]);

  const expressionLookup = useMemo(
    () => buildExpressionLookupMap(threadExpressions),
    [threadExpressions]
  );

  const title = isGroup
    ? conversation.name || 'Squad Group'
    : effectivePeer?.display_name || effectivePeer?.username || '';
  const memberCount = conversation.members?.length ?? 1;
  const onlineCount = isGroup
    ? (conversation.members ?? []).filter(
        (m) => (m.profile?.status && m.profile.status !== 'offline') || m.user_id === currentUser.id
      ).length
    : 0;
  const subtitle = isGroup
    ? `${memberCount} ${memberCount === 1 ? 'member' : 'members'} · ${onlineCount} online`
    : effectivePeer?.username
    ? `@${effectivePeer.username}`
    : '';

  const pinnedMessages = useMemo(() => {
    const seen = new Set<string>();
    return messages.filter((m) => {
      if (!m?.id || seen.has(m.id) || !m.pinned_at || m.deleted_at) return false;
      seen.add(m.id);
      return true;
    });
  }, [messages]);

  useEffect(() => {
    if (!searchQuery) {
      bottomRef.current?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
    }
  }, [messages.length, conversation.id, activeChannelId, reducedMotion, searchQuery]);

  useEffect(() => {
    if (!attachment) {
      setAttachmentPreview(null);
      return;
    }
    const url = URL.createObjectURL(attachment);
    setAttachmentPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [attachment]);

  const peerEffectiveStatus =
    effectivePeer && effectivePeer.show_online_status
      ? effectivePeer.status
      : 'offline';
  const peerStatusLabel =
    peerEffectiveStatus === 'online'
      ? 'Online'
      : peerEffectiveStatus === 'away'
      ? 'Away'
      : peerEffectiveStatus === 'dnd'
      ? 'Do Not Disturb'
      : 'Offline';

  useEffect(() => {
    recordedVoiceUrlRef.current = recordedVoice?.previewUrl ?? null;
  }, [recordedVoice]);

  useEffect(() => {
    const mgr = uploadManagerRef.current;
    if (!mgr) return;
    return mgr.subscribe(setUploadSnapshot);
  }, []);

  useEffect(() => {
    const mgr = uploadManagerRef.current;
    if (!mgr) return;
    const isGroup = conversation.type === 'group';
    const boostCap = isGroup
      ? getEffectiveServerUploadLimitBytes(
          conversation.activated_boost_level ?? 0,
          shardsState?.effectiveTier ?? 'free'
        )
      : shardsState?.uploadLimitBytes;
    const maxBytes =
      isGroup && shardsState?.effectiveTier === 'free'
        ? boostCap
        : Math.max(shardsState?.uploadLimitBytes ?? 0, boostCap ?? 0) || shardsState?.uploadLimitBytes;
    mgr.configure({
      maxUploadBytes: maxBytes,
      uploadTierLabel:
        shardsState?.effectiveTier === 'shards'
          ? 'Shards'
          : shardsState?.effectiveTier === 'basic'
          ? 'Shards Basic'
          : isGroup && (conversation.activated_boost_level ?? 0) >= 2
          ? `Boost Level ${conversation.activated_boost_level}`
          : 'Free',
    });
  }, [
    conversation.type,
    conversation.activated_boost_level,
    shardsState?.uploadLimitBytes,
    shardsState?.effectiveTier,
  ]);

  useEffect(() => {
    setAttachmentMenuOpen(false);
    setCallMenuOpen(false);
    uploadManagerRef.current?.clearAll();
    if (recordingControllerRef.current) {
      void recordingControllerRef.current.cancel();
      recordingControllerRef.current = null;
      setRecording(false);
      setRecordSeconds(0);
    }
    if (recordedVoiceUrlRef.current) {
      revokeVoicePreviewUrl(recordedVoiceUrlRef.current);
      setRecordedVoice(null);
    }
  }, [conversation.id]);

  useEffect(() => {
    return () => {
      if (recordingControllerRef.current) {
        void recordingControllerRef.current.cancel();
        recordingControllerRef.current = null;
      }
      if (recordedVoiceUrlRef.current) {
        revokeVoicePreviewUrl(recordedVoiceUrlRef.current);
      }
    };
  }, []);

  const filteredMessages = useMemo(() => {
    const seen = new Set<string>();
    const uniqueMsgs = messages.filter((m) => {
      if (!m?.id || seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    });
    const q = searchQuery.trim().toLowerCase();
    if (!q) return uniqueMsgs;
    return uniqueMsgs.filter(
      (m) =>
        m.content.toLowerCase().includes(q) ||
        m.sender?.display_name.toLowerCase().includes(q) ||
        (m.attachment_name || '').toLowerCase().includes(q)
    );
  }, [messages, searchQuery]);

  const pendingReadIdsRef = useRef<Set<string>>(new Set());
  const flushReadTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (flushReadTimerRef.current !== null) {
        window.clearTimeout(flushReadTimerRef.current);
        flushReadTimerRef.current = null;
      }
      pendingReadIdsRef.current.clear();
    };
  }, [conversation.id, activeChannelId]);

  // Mark incoming messages as read only when the conversation is visible and
  // each message actually enters the user's viewport.
  useEffect(() => {
    if (!isVisible || !onMessagesViewedRef.current) return;
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return;

    const root = scrollContainerRef.current;
    if (!root) return;

    const flush = () => {
      flushReadTimerRef.current = null;
      if (pendingReadIdsRef.current.size === 0) return;
      if (document.visibilityState !== 'visible') {
        pendingReadIdsRef.current.clear();
        return;
      }
      const batch = Array.from(pendingReadIdsRef.current);
      pendingReadIdsRef.current.clear();
      onMessagesViewedRef.current?.(batch);
    };

    const queueViewed = (msgId: string) => {
      if (document.visibilityState !== 'visible') return;
      pendingReadIdsRef.current.add(msgId);
      if (flushReadTimerRef.current === null) {
        flushReadTimerRef.current = window.setTimeout(flush, 80);
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        if (document.visibilityState !== 'visible') return;
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const msgId = (entry.target as HTMLElement).dataset.messageId;
            if (msgId) {
              queueViewed(msgId);
              observer.unobserve(entry.target);
            }
          }
        }
      },
      { root, threshold: 0.2 }
    );

    const observeUnreadMessages = () => {
      if (document.visibilityState !== 'visible') return;
      for (const msg of filteredMessages) {
        if (
          msg.sender_id === currentUser.id ||
          Boolean(msg.deleted_at) ||
          msg.message_type === 'system'
        ) {
          continue;
        }
        const alreadyRead = (msg.reads ?? []).some((r) => r.user_id === currentUser.id);
        if (alreadyRead) continue;
        const el = messageRefs.current[msg.id];
        if (el) observer.observe(el);
      }
    };

    const checkVisibleUnread = () => {
      if (document.visibilityState !== 'visible') return;
      const rootRect = root.getBoundingClientRect();
      if (rootRect.height <= 0) return;
      for (const msg of filteredMessages) {
        if (
          msg.sender_id === currentUser.id ||
          Boolean(msg.deleted_at) ||
          msg.message_type === 'system'
        ) {
          continue;
        }
        const alreadyRead = (msg.reads ?? []).some((r) => r.user_id === currentUser.id);
        if (alreadyRead) continue;
        const el = messageRefs.current[msg.id];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.bottom > rootRect.top + 8 && rect.top < rootRect.bottom - 8) {
          queueViewed(msg.id);
        }
      }
    };

    observeUnreadMessages();
    checkVisibleUnread();
    const initialScanTimer = window.setTimeout(checkVisibleUnread, 180);

    const handleScroll = () => {
      checkVisibleUnread();
    };
    root.addEventListener('scroll', handleScroll, { passive: true });

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        observer.disconnect();
        observeUnreadMessages();
        checkVisibleUnread();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      observer.disconnect();
      root.removeEventListener('scroll', handleScroll);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.clearTimeout(initialScanTimer);
    };
  }, [filteredMessages, currentUser.id, conversation.id, activeChannelId, isVisible]);

  const discardRecordedVoice = () => {
    if (recordedVoice?.previewUrl) {
      revokeVoicePreviewUrl(recordedVoice.previewUrl);
    }
    setRecordedVoice(null);
  };

  const startVoiceRecording = async () => {
    if (recording) return;
    if (!canRecordVoice) {
      setSendError("You don't have permission to send voice messages in this channel.");
      return;
    }
    setSendError(null);
    setAttachmentMenuOpen(false);
    setCallMenuOpen(false);
    discardRecordedVoice();
    setRecordSeconds(0);
    setRecordingBars(Array.from({ length: 16 }, () => 0.18));

    try {
      const controller = await startUnifiedVoiceRecording({
        onAmplitude: (bars) => setRecordingBars(bars),
        onElapsedMs: (elapsedMs) => setRecordSeconds(Math.floor(elapsedMs / 1000)),
        onAutoStopped: (note) => {
          recordingControllerRef.current = null;
          setRecording(false);
          setRecordedVoice(note);
        },
      });
      recordingControllerRef.current = controller;
      setRecording(true);
    } catch (err) {
      recordingControllerRef.current = null;
      setRecording(false);
      setSendError(
        extractApiErrorMessage(
          err,
          'Microphone permission denied. Allow microphone access in your browser or Android App Settings.'
        )
      );
    }
  };

  const stopVoiceRecording = async () => {
    const controller = recordingControllerRef.current;
    recordingControllerRef.current = null;
    setRecording(false);
    if (!controller) return;
    try {
      const note = await controller.stop();
      setRecordedVoice(note);
    } catch (err) {
      setSendError(extractApiErrorMessage(err, 'Unable to finalize voice recording.'));
    }
  };

  const cancelVoiceRecording = async () => {
    const controller = recordingControllerRef.current;
    recordingControllerRef.current = null;
    setRecording(false);
    setRecordSeconds(0);
    if (controller) {
      await controller.cancel().catch(() => {});
    }
  };

  const handleFilesSelected = (files: FileList | File[] | null) => {
    if (!files || files.length === 0 || !uploadManagerRef.current) return;
    setSendError(null);
    const { rejected } = uploadManagerRef.current.addFiles(files);
    if (rejected.length > 0) {
      setSendError(
        rejected
          .slice(0, 3)
          .map((r) => `${r.name}: ${r.reason}`)
          .join(' · ')
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const mgr = uploadManagerRef.current;
    const queuedItems = mgr
      ? mgr.getSnapshot().items.filter((i) => i.status === 'queued' || i.status === 'failed')
      : [];
    const hasBatchFiles = queuedItems.length > 0;
    if (
      (!draft.trim() && !attachment && !hasBatchFiles && !recordedVoice) ||
      sending ||
      recording ||
      !canSendInChannel
    ) {
      return;
    }
    // Functional slash command interception in communities
    if (
      isGroup &&
      draft.trim().startsWith('/') &&
      !attachment &&
      !hasBatchFiles &&
      !recordedVoice &&
      onExecuteCommand
    ) {
      setSending(true);
      setSendError(null);
      setCommandNotice(null);
      try {
        const result = await onExecuteCommand(draft.trim(), activeChannel?.id ?? null);
        if (result?.message) {
          setCommandNotice(result.message);
        }
        setDraft('');
      } catch (err) {
        setSendError(extractApiErrorMessage(err, 'Command failed.'));
      } finally {
        setSending(false);
      }
      return;
    }

    setSending(true);
    setSendError(null);
    const msgType =
      isGroup &&
      ((isAnnouncement && canPostAnnouncements) ||
        activeChannel?.channel_type === 'announcement')
        ? 'announcement'
        : 'text';
    const targetChannel = activeChannel?.id ?? null;

    try {
      if (hasBatchFiles && mgr) {
        let usedCaption = false;
        await mgr.startQueue(async (item, onProgress) => {
          const itemCaption = !usedCaption ? draft : '';
          usedCaption = true;
          await onSendMessage({
            content: itemCaption,
            messageType: msgType,
            replyToId: replyTo?.id ?? null,
            attachmentFile: item.file,
            onUploadProgress: onProgress,
            channelId: targetChannel,
          });
        });
        const afterSnap = mgr.getSnapshot();
        if (afterSnap.failedCount === 0) {
          mgr.clearCompleted();
          setDraft('');
          setReplyTo(null);
          setIsAnnouncement(false);
          setEmojiOpen(false);
        } else {
          setSendError(
            `${afterSnap.failedCount} attachment${afterSnap.failedCount === 1 ? '' : 's'} failed. Retry or remove failed items.`
          );
        }
        return;
      }

      await onSendMessage({
        content: draft,
        messageType: msgType,
        replyToId: replyTo?.id ?? null,
        attachmentFile: attachment,
        onUploadProgress: (pct) => setUploadProgress(pct),
        voiceBlob: recordedVoice
          ? {
              file: recordedVoice.file,
              durationSeconds: recordedVoice.durationSeconds,
              waveformPeaks: recordedVoice.peaks,
            }
          : null,
        channelId: targetChannel,
      });
      setDraft('');
      setReplyTo(null);
      setAttachment(null);
      setUploadProgress(null);
      discardRecordedVoice();
      setIsAnnouncement(false);
      setEmojiOpen(false);
    } catch (err) {
      setSendError(extractApiErrorMessage(err, 'Failed to send message.'));
      setUploadProgress(null);
    } finally {
      setSending(false);
    }
  };

  const handleNativeCamera = async () => {
    try {
      const file = await pickNativeImageAsFile();
      if (file) handleFilesSelected([file]);
    } catch (err) {
      setSendError(extractApiErrorMessage(err, 'Unable to access camera/gallery.'));
    }
  };

  const scrollToMessage = (id: string) => {
    const el = messageRefs.current[id];
    if (el) {
      el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
    }
  };

  const handleCopyMessage = (msg: Message) => {
    const text = msg.content || msg.attachment_name || '';
    if (!text) return;
    void navigator.clipboard?.writeText(text);
    setCopiedMsgId(msg.id);
    window.setTimeout(() => {
      setCopiedMsgId((cur) => (cur === msg.id ? null : cur));
    }, 1500);
  };

  const isAttachmentImage = Boolean(
    attachment &&
      (attachment.type.startsWith('image/') ||
        /\.(jpg|jpeg|png|webp|gif)$/i.test(attachment.name))
  );
  const isAttachmentVideo = Boolean(
    attachment &&
      (attachment.type.startsWith('video/') || /\.(mp4|m4v|webm|mov)$/i.test(attachment.name))
  );

  const boostCount = Math.max(0, Number(conversation.boost_count ?? 0));
  const boostProgress = computeServerBoostProgress(boostCount, conversation.activated_boost_level);
  const boostLevel = boostProgress.activatedLevel;
  const boostTarget = boostProgress.requiredForNext;
  const boostProgressPct = boostProgress.progressPercent;

  const renderChannelRow = (ch: GroupChannel) => {
    const isVoice = ch.channel_type === 'voice';
    const isActive =
      !selectedCategory &&
      (isVoice
        ? groupView === 'voiceRoom' || (inVoiceRoom && activeVoiceChannelId === ch.id)
        : activeChannel?.id === ch.id && groupView !== 'voiceRoom' && groupView !== 'invite');
    return (
      <div key={`ch-${ch.id}`} className="space-y-1">
        <div
          className={`min-h-[44px] rounded-2xl border flex items-center transition-colors ${
            isActive
              ? 'bg-white/[0.14] border-white/30 text-white'
              : 'bg-[#141417] border-white/[0.07] text-neutral-200 hover:text-white hover:bg-[#1C1C20] hover:border-white/20'
          }`}
        >
          <button
            type="button"
            onClick={() => openChannelView(ch)}
            className="flex-1 min-w-0 min-h-[44px] pl-3.5 pr-2 text-sm font-medium flex items-center gap-2.5 text-left cursor-pointer press-scale"
          >
            {channelIcon(ch)}
            <span className="truncate">{ch.name}</span>
            {ch.is_archived && (
              <span className="px-1.5 py-0.5 rounded bg-white/10 text-[9px] font-bold uppercase tracking-wider text-neutral-300 shrink-0">
                Archived
              </span>
            )}
            {ch.is_private && !isActive && <Lock className="w-3.5 h-3.5 text-neutral-500 shrink-0" />}
            {isVoice && uniqueVoiceParticipants.length > 0 && (
              <span
                className={`ml-auto text-[11px] font-mono-tabular ${
                  isActive ? 'text-white/80' : 'text-neutral-400'
                }`}
              >
                {uniqueVoiceParticipants.length}
              </span>
            )}
          </button>
          {showSettingsButton && (
            <button
              type="button"
              onClick={() => setContextMenuTarget({ type: 'channel', ch })}
              aria-label={`Channel options for ${ch.name}`}
              className={`h-8 w-8 mr-1.5 rounded-xl flex items-center justify-center cursor-pointer shrink-0 ${
                isActive
                  ? 'text-white/80 hover:text-white hover:bg-white/10'
                  : 'text-neutral-500 hover:text-white hover:bg-white/10'
              }`}
            >
              <MoreVertical className="w-4 h-4" />
            </button>
          )}
        </div>
        {isVoice && uniqueVoiceParticipants.length > 0 && (
          <div className="pl-7 space-y-1">
            {uniqueVoiceParticipants.slice(0, 4).map((vp) => (
              <div
                key={vp.user_id}
                className="flex items-center gap-2 py-0.5 text-xs text-neutral-400"
              >
                <Avatar
                  src={vp.profile?.avatar_url}
                  name={vp.profile?.display_name || 'Member'}
                  size="xs"
                />
                <span className="truncate">{vp.profile?.display_name || 'Member'}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderChannelTree = () => (
    <div className="space-y-4">
      {groupChannels.length === 0 && categories.length === 0 ? (
        <div className="rounded-3xl bg-[#141417] border border-white/[0.08] p-5 text-center space-y-3">
          <p className="text-sm font-semibold text-white">No channels yet</p>
          <p className="text-xs text-neutral-400 leading-relaxed">
            Sync default channels or create your first channel in this group.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {onRefreshChannels && (
              <button
                type="button"
                disabled={refreshingChannels}
                onClick={() => {
                  setRefreshingChannels(true);
                  void Promise.resolve(onRefreshChannels()).finally(() =>
                    setRefreshingChannels(false)
                  );
                }}
                className="min-h-[40px] px-4 rounded-2xl bg-white text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingChannels ? 'animate-spin' : ''}`} />
                Load Default Channels
              </button>
            )}
            {showSettingsButton && (
              <button
                type="button"
                onClick={() => {
                  if (onCreateChannel) onCreateChannel();
                  else onOpenGroupSettings();
                }}
                className="min-h-[40px] px-4 rounded-2xl bg-[#1C1C20] border border-white/[0.09] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Create Channel
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {categories.map((cat) => {
            const catChs = groupChannels.filter((c) => c.category_id === cat.id);
            const isCatSelected = selectedCategory?.id === cat.id;
            const collapsed = isCategoryCollapsed(cat);
            return (
              <section key={`cat-${cat.id}`} className="space-y-2">
                <div
                  className={`flex items-center justify-between gap-1.5 rounded-2xl px-2.5 py-2 border transition-colors ${
                    isCatSelected
                      ? 'bg-[#1E1E22] border-white/35 text-white'
                      : 'bg-transparent border-transparent hover:bg-[#161618] text-neutral-300'
                  }`}
                >
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      clearCategoryLongPress();
                      longPressTriggeredRef.current = false;
                      if (!showSettingsButton) return;
                      longPressStartRef.current = { x: e.clientX, y: e.clientY };
                      longPressTimerRef.current = window.setTimeout(() => {
                        longPressTriggeredRef.current = true;
                        longPressTimerRef.current = null;
                        openCategoryManagePage(cat);
                      }, 480);
                    }}
                    onPointerMove={(e) => {
                      if (!longPressStartRef.current || longPressTimerRef.current === null) return;
                      const dx = e.clientX - longPressStartRef.current.x;
                      const dy = e.clientY - longPressStartRef.current.y;
                      if (Math.hypot(dx, dy) > 8) {
                        clearCategoryLongPress();
                      }
                    }}
                    onPointerUp={clearCategoryLongPress}
                    onPointerCancel={clearCategoryLongPress}
                    onPointerLeave={clearCategoryLongPress}
                    onContextMenu={(e) => {
                      e.preventDefault();
                    }}
                    onClick={() => {
                      clearCategoryLongPress();
                      if (longPressTriggeredRef.current) {
                        longPressTriggeredRef.current = false;
                        return;
                      }
                      openCategoryChannelsView(cat);
                    }}
                    aria-label={
                      showSettingsButton
                        ? `Open ${cat.name} channels (hold to manage category)`
                        : `Open ${cat.name} channels`
                    }
                    className="flex-1 min-w-0 min-h-[28px] text-[11px] font-bold uppercase tracking-wider flex items-center gap-2 text-left cursor-pointer select-none"
                  >
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 text-neutral-400" />
                    <span className="truncate">{cat.name}</span>
                    {cat.is_private && <Lock className="w-3 h-3 text-neutral-500 shrink-0" />}
                    <span className="ml-auto text-[10px] font-mono-tabular text-neutral-500 shrink-0">
                      {catChs.length}
                    </span>
                  </button>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleCategoryCollapsed(cat)}
                      aria-label={`Toggle ${cat.name} channels`}
                      aria-expanded={!collapsed}
                      className="h-7 w-7 rounded-xl text-neutral-500 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                    >
                      {collapsed ? (
                        <ChevronRight className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {showSettingsButton && (
                      <button
                        type="button"
                        onClick={() => openCategoryManagePage(cat)}
                        aria-label={`Category options for ${cat.name}`}
                        className="h-7 w-7 rounded-xl text-neutral-500 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                      >
                        <Settings className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                {!collapsed && catChs.length > 0 && (
                  <div className="space-y-1.5">
                    {catChs.map((ch) => renderChannelRow(ch))}
                  </div>
                )}
              </section>
            );
          })}

          {groupChannels
            .filter((c) => !c.category_id || !categories.some((cat) => cat.id === c.category_id))
            .map((ch) => renderChannelRow(ch))}

          {effectiveHideMuted && mutedHiddenChannels.length > 0 && (
            <div className="pt-2 border-t border-white/[0.06] space-y-2">
              <button
                type="button"
                onClick={() => setShowHiddenMuted((v) => !v)}
                className="w-full px-2.5 py-2 rounded-xl bg-[#141417] border border-white/[0.07] hover:border-white/25 text-xs font-semibold text-neutral-400 hover:text-white flex items-center justify-between cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <BellOff className="w-3.5 h-3.5" />
                  <span>Hidden Muted Channels ({mutedHiddenChannels.length})</span>
                </span>
                {showHiddenMuted ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>
              {showHiddenMuted && (
                <div className="space-y-1.5 opacity-85">
                  {mutedHiddenChannels.map((ch) => (
                    <div key={`hidden-muted-${ch.id}`} className="flex items-center gap-1.5">
                      <div className="flex-1 min-w-0">{renderChannelRow(ch)}</div>
                      <button
                        type="button"
                        disabled={savingChannelNotify}
                        onClick={() => void handleSetChannelNotify(ch.id, { action: 'unmute' })}
                        className="min-h-[38px] px-2.5 rounded-xl bg-[#18181D] border border-white/15 hover:border-white/40 text-[11px] font-semibold text-white shrink-0 cursor-pointer"
                      >
                        Unmute
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );

  const triggerOpenServerBoosts = () => {
    if (onBoostCommunity) {
      void onBoostCommunity();
    } else {
      onOpenGroupSettings('boost');
    }
  };

  const renderQuickActionsGrid = (compact = false) => (
    <div className="grid grid-cols-4 gap-1.5">
      <button
        type="button"
        data-testid="server-sidebar-boost-btn"
        aria-label="Server Boosts"
        onClick={(e) => {
          e.stopPropagation();
          triggerOpenServerBoosts();
        }}
        className={`${
          compact ? 'py-2 px-1' : 'py-2.5 px-1.5'
        } rounded-[14px] bg-white text-black hover:bg-[#E5E5E5] flex flex-col items-center justify-center gap-1 cursor-pointer press-scale transition-colors`}
      >
        <Sparkles className="w-3.5 h-3.5" />
        <span className="text-[10px] font-bold leading-none">Boost</span>
      </button>
      <button
        type="button"
        onClick={() => {
          setSelectedCategoryId(null);
          setGroupView('invite');
        }}
        className={`${
          compact ? 'py-2 px-1' : 'py-2.5 px-1.5'
        } rounded-[14px] bg-[#1C1C20] border border-white/[0.08] hover:border-white/25 text-white flex flex-col items-center justify-center gap-1 cursor-pointer press-scale transition-colors`}
      >
        <Link2 className="w-3.5 h-3.5" />
        <span className="text-[10px] font-semibold leading-none">Invite</span>
      </button>
      <button
        type="button"
        onClick={() => {
          if (onOpenCommunityOverview) onOpenCommunityOverview();
          else onOpenGroupSettings();
        }}
        className={`${
          compact ? 'py-2 px-1' : 'py-2.5 px-1.5'
        } rounded-[14px] bg-[#1C1C20] border border-white/[0.08] hover:border-white/25 text-white flex flex-col items-center justify-center gap-1 cursor-pointer press-scale transition-colors`}
      >
        <Bell className="w-3.5 h-3.5" />
        <span className="text-[10px] font-semibold leading-none">Notify</span>
      </button>
      <button
        type="button"
        onClick={() => {
          if (showSettingsButton) onOpenGroupSettings();
          else if (onOpenCommunityOverview) onOpenCommunityOverview();
        }}
        className={`${
          compact ? 'py-2 px-1' : 'py-2.5 px-1.5'
        } rounded-[14px] bg-[#1C1C20] border border-white/[0.08] hover:border-white/25 text-white flex flex-col items-center justify-center gap-1 cursor-pointer press-scale transition-colors`}
      >
        <Settings className="w-3.5 h-3.5" />
        <span className="text-[10px] font-semibold leading-none">
          {showSettingsButton ? 'Settings' : 'Info'}
        </span>
      </button>
    </div>
  );

  return (
    <div className="flex h-full w-full bg-[#0B0B0D] relative overflow-hidden">
      {/* Full-Height Group & Channel Sidebar (Full-screen on mobile when browsing group, docked full-height on desktop) */}
      {isGroup && (
        <aside
          aria-label="Community sidebar"
          className={`${
            groupView === 'sidebar' ? 'flex w-full' : 'hidden'
          } lg:flex lg:w-[304px] xl:w-[320px] shrink-0 h-full flex-col bg-[#0D0D0F] border-r border-white/[0.07] overflow-hidden`}
        >
          {/* Optional Group Banner */}
          {isSafeMediaUrl(conversation.banner_url) && (
            <div className="relative h-24 w-full overflow-hidden shrink-0">
              <img
                src={conversation.banner_url!}
                alt={`${title} banner`}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover opacity-70"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0D0D0F] via-black/45 to-transparent" />
            </div>
          )}

          {/* Pinned Group Header */}
          <div className="px-4 pt-4 pb-2 space-y-3 shrink-0">
            <div className="flex items-center gap-2.5">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  aria-label="Back to groups"
                  className="lg:hidden min-h-[40px] min-w-[40px] rounded-2xl bg-[#161618] border border-white/[0.09] hover:border-white/25 text-white flex items-center justify-center cursor-pointer press-scale shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (onOpenCommunityOverview) onOpenCommunityOverview();
                  else onOpenGroupSettings();
                }}
                className="flex-1 min-w-0 rounded-2xl bg-[#161618] border border-white/[0.09] hover:border-white/25 p-2.5 text-left flex items-center gap-3 cursor-pointer transition-colors"
              >
                <Avatar
                  src={conversation.icon_url}
                  name={title || 'Community'}
                  size="md"
                  shape="rounded"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="font-display text-sm font-bold text-white truncate">{title}</p>
                    {conversation.is_verified && <BadgeCheck className="w-3.5 h-3.5 text-white shrink-0" />}
                  </div>
                  <p className="text-[11px] text-[#A0A0A0] font-mono-tabular truncate">{subtitle}</p>
                </div>
                <ChevronRight className="w-4 h-4 text-[#A0A0A0] shrink-0" />
              </button>
            </div>

            {/* Boost Progress Bar + Quick Actions */}
            <div className="rounded-2xl bg-[#161618] border border-white/[0.09] p-3 space-y-2.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  triggerOpenServerBoosts();
                }}
                aria-label={`Open Server Boosts (Level ${boostLevel}, ${boostCount} of ${boostTarget} boosts)`}
                className="w-full text-left space-y-2 rounded-xl hover:opacity-90 transition-opacity cursor-pointer"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-white flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-white" />
                    Level {boostLevel}
                  </span>
                  <span className="text-[#A0A0A0] font-mono-tabular">
                    {boostCount}/{boostTarget} boosts · {boostProgressPct}%
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-white rounded-full transition-all duration-500 ease-out"
                    style={{ width: `${boostProgressPct}%` }}
                  />
                </div>
              </button>
              {renderQuickActionsGrid(true)}
            </div>
          </div>

          {/* Full-Height Scrollable Categories & Channels */}
          <nav
            aria-label="Group channels"
            className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3"
          >
            {renderChannelTree()}
          </nav>

          {/* Pinned Bottom Action Bar */}
          {showSettingsButton && (
            <div className="px-3.5 py-3 bg-[#0B0B0D] grid grid-cols-2 gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (onCreateChannel) onCreateChannel();
                  else onOpenGroupSettings('channels');
                }}
                className="min-h-[42px] px-3 rounded-2xl bg-[#161618] border border-white/[0.09] hover:border-white/25 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Plus className="w-4 h-4" />
                Channel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onCreateCategory) onCreateCategory();
                  else onOpenGroupSettings('channels');
                }}
                className="min-h-[42px] px-3 rounded-2xl bg-[#161618] border border-white/[0.09] hover:border-white/25 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Plus className="w-4 h-4" />
                Category
              </button>
            </div>
          )}
        </aside>
      )}

      {/* Dedicated Server Invite Screen (Phase 05) */}
      {isGroup && groupView === 'invite' && (
        <div className="flex flex-1 min-w-0 h-full">
          <Suspense fallback={null}>
            <ServerInviteView
              group={conversation}
              friendships={friendships}
              currentUserId={currentUser.id}
              canCreateInvites={showSettingsButton || combinedRoleContext.merged.create_invites !== false}
              onBack={() => setGroupView('sidebar')}
              onOpenConversation={onOpenConversation}
            />
          </Suspense>
        </div>
      )}

      {/* Dedicated Voice Room Screen (Phase 09 - 11) */}
      {isGroup && groupView === 'voiceRoom' && (() => {
        const resolvedVoiceCh: GroupChannel =
          groupChannels.find((c) => c.id === (selectedVoiceChannelId || activeVoiceChannelId)) ??
          groupChannels.find((c) => c.channel_type === 'voice') ?? {
            id: `${conversation.id}-voice`,
            conversation_id: conversation.id,
            name: 'Voice Room',
            slug: 'voice-room',
            description: 'Voice Room',
            channel_type: 'voice',
            position: 99,
            is_readonly: false,
            is_private: false,
            category_id: null,
            allowed_roles: [],
            slowmode_seconds: 0,
            created_at: conversation.created_at,
            updated_at: conversation.updated_at,
          };
        return (
          <div className="flex flex-1 min-w-0 h-full">
            <VoiceRoomView
              groupId={conversation.id}
              activatedBoostLevel={conversation.activated_boost_level ?? 0}
              voiceBitrateKbps={conversation.voice_bitrate_kbps ?? 64}
              hdStreaming={Boolean(conversation.hd_streaming_enabled)}
              channel={resolvedVoiceCh}
              groupName={title || 'Server'}
              currentUser={currentUser}
              participants={uniqueVoiceParticipants}
              isJoined={inVoiceRoom}
              isJoining={isJoiningVoice}
              isMuted={isMuted}
              isDeafened={isDeafened}
              isSpeaking={isSpeaking}
              isScreenSharing={isVoiceScreenSharing}
              localScreenStream={localVoiceScreenStream}
              remoteScreenShare={remoteVoiceScreenShare}
              peerConnectionStates={voicePeerStates}
              error={voiceError}
              canInvite={showSettingsButton || combinedRoleContext.merged.create_invites !== false}
              speechAlertsConfig={conversation.speech_alerts_config ?? null}
              userSpeechAlertsEnabled={myMember?.speech_alerts_enabled !== false}
              onToggleSpeechAlertsOptOut={async (enabled) => {
                await patchGroupMember(conversation.id, currentUser.id, {
                  speech_alerts_enabled: enabled,
                });
                await onRefreshChannels?.();
              }}
              onBack={() => setGroupView('sidebar')}
              onJoinVoice={() => onJoinVoice(resolvedVoiceCh.id)}
              onLeaveVoice={onLeaveVoice}
              onToggleMute={onToggleMute}
              onToggleDeafen={onToggleDeafen}
              onToggleScreenShare={() => onToggleVoiceScreenShare?.()}
              onOpenChannelChat={() => {
                const textCh = groupChannels.find((c) => c.channel_type !== 'voice');
                if (textCh) onSelectChannel?.(textCh.id);
                setSelectedCategoryId(null);
                setGroupView('channel');
              }}
              onOpenInvite={() => setGroupView('invite')}
              onDismissError={onDismissVoiceError}
            />
          </div>
        );
      })()}

      {/* Read-Only Category Channels View (Single Tap - Phase 03) */}
      {isGroup && selectedCategory && groupView === 'categoryChannels' && (
        <div className="flex flex-1 min-w-0 h-full">
          <CategoryChannelsView
            category={selectedCategory}
            channels={groupChannels.filter((c) => c.category_id === selectedCategory.id)}
            activeChannelId={activeChannel?.id ?? null}
            voiceParticipants={uniqueVoiceParticipants}
            reducedMotion={reducedMotion}
            onBack={() => {
              setSelectedCategoryId(null);
              setGroupView('sidebar');
            }}
            onSelectChannel={(ch) => openChannelView(ch)}
          />
        </div>
      )}

      {/* Full-Screen Category Management Page (Authorized Long-Press - Phase 03 / 04) */}
      {isGroup && selectedCategory && groupView === 'categoryManage' && showSettingsButton && (
        <div className="flex flex-1 min-w-0 h-full">
          <CategoryManagementPage
            groupId={conversation.id}
            category={selectedCategory}
            channels={groupChannels.filter((c) => c.category_id === selectedCategory.id)}
            permissionOverrides={permissionOverrides}
            canManage={showSettingsButton}
            reducedMotion={reducedMotion}
            onBack={() => {
              setSelectedCategoryId(null);
              setGroupView('sidebar');
            }}
            onOpenChannel={(ch) => openChannelView(ch)}
            onManageCategoryPermissions={onManageCategoryPermissions}
            onManageChannelPermissions={onManageChannelPermissions}
            onSyncCategoryPermissions={onSyncCategoryPermissions}
            onDeleteCategory={onDeleteCategory}
            onDeleteChannel={onDeleteChannel}
            onMoveChannel={onMoveChannel}
            onMoveCategory={onMoveCategory}
            onRefreshWorkspace={onRefreshChannels}
          />
        </div>
      )}

      {/* Main Full-Screen Channel Conversation Column */}
      <div
        className={`${
          isGroup
            ? groupView === 'invite' ||
              groupView === 'voiceRoom' ||
              groupView === 'categoryChannels' ||
              groupView === 'categoryManage'
              ? 'hidden'
              : groupView === 'channel'
              ? 'flex'
              : 'hidden lg:flex'
            : 'flex'
        } flex-col flex-1 min-w-0 h-full bg-[#111113] relative`}
      >
        {/* Header */}
        <header
          className={`px-3.5 sm:px-5 py-3 border-b flex items-center justify-between gap-2 sm:gap-3 shrink-0 ${
            isPrivateDm
              ? 'border-white/[0.08] bg-[#0A0A0C]/95 backdrop-blur-md'
              : 'border-[#26262A] bg-[#0D0D0F]'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {(isPrivateDm ? Boolean(onBack) : true) && (
              <button
                type="button"
                onClick={() => {
                  if (isGroup) setGroupView('sidebar');
                  else onBack?.();
                }}
                aria-label={isGroup ? 'Back to channels' : 'Back to home'}
                className={`${
                  isPrivateDm ? 'flex' : 'lg:hidden flex'
                } min-h-[42px] min-w-[42px] items-center justify-center rounded-2xl bg-[#161618] border border-[#2C2C30] ${
                  isPrivateDm ? 'hover:border-[#DC2626]/50' : 'hover:border-white/35'
                } text-white press-scale cursor-pointer shrink-0`}
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}

            <button
              type="button"
              aria-label={isGroup && activeChannel ? 'Open channel details' : isGroup ? 'Open community profile' : undefined}
              onClick={() => {
                if (!isGroup && effectivePeer) onOpenProfile(effectivePeer);
                else if (isGroup) {
                  if (activeChannel) setChannelDetailsOpen(true);
                  else if (onOpenCommunityOverview) onOpenCommunityOverview();
                  else onOpenGroupSettings();
                }
              }}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
            >
              {loadingPeer && !effectivePeer ? (
                <div className="w-10 h-10 rounded-full fc-skeleton border border-white/[0.08] shrink-0" />
              ) : isGroup ? (
                <div className="w-10 h-10 rounded-2xl bg-[#161618] border border-[#2C2C30] flex items-center justify-center text-white shrink-0 overflow-hidden">
                  {activeChannel ? (
                    channelIcon(activeChannel)
                  ) : conversation.icon_url ? (
                    <ServerIcon
                      serverId={conversation.id}
                      serverName={title}
                      customIconUrl={conversation.icon_url}
                      className="w-full h-full flex items-center justify-center p-1"
                    />
                  ) : (
                    <Hash className="w-4 h-4" />
                  )}
                </div>
              ) : (
                <Avatar
                  src={effectivePeer?.avatar_url}
                  name={title || 'Player'}
                  size="md"
                  shape="circle"
                  status={peerEffectiveStatus}
                  showStatus={true}
                  decorationId={effectivePeer?.equipped_decoration_id}
                />
              )}
              <div className="min-w-0 flex-1">
                {loadingPeer && !effectivePeer ? (
                  <div className="space-y-1.5 py-1">
                    <div className="h-4 w-28 rounded-md fc-skeleton" />
                    <div className="h-3 w-16 rounded-md fc-skeleton" />
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <h2 className="font-display text-base sm:text-lg font-bold text-white truncate group-hover:text-neutral-300 transition-colors">
                        {isGroup ? (activeChannel ? activeChannel.name : title) : title}
                      </h2>
                      {!isGroup && (
                        <>
                          <StaffTeamBadge
                            isStaff={effectivePeer?.is_staff}
                            label={effectivePeer?.staff_badge_label}
                            compact
                          />
                          <ProfileTagBadge profile={effectivePeer} compact />
                        </>
                      )}
                      {isGroup && !activeChannel && conversation.is_verified && (
                        <BadgeCheck
                          aria-label="Verified community"
                          className="w-4 h-4 text-white shrink-0"
                        />
                      )}
                      {isGroup && !activeChannel && conversation.server_tag && (
                        <ServerTagBadge
                          serverId={conversation.id}
                          serverName={title}
                          label={conversation.server_tag}
                          iconKey={conversation.server_tag_icon_key}
                          iconUrl={conversation.server_tag_icon_url}
                          bgColor={conversation.server_tag_bg_color}
                          textColor={conversation.server_tag_text_color}
                          sizeConfig={conversation.server_tag_size_config}
                          className="hidden sm:inline-flex"
                        />
                      )}
                    </div>
                    {isPrivateDm ? (
                      <div className="text-xs font-mono-tabular truncate flex items-center gap-2 text-[#9E9EA8]">
                        {effectivePeer?.username && <span>@{effectivePeer.username}</span>}
                        {effectivePeer?.username && <span className="text-white/20">·</span>}
                        <span className="flex items-center gap-1.5">
                          <span
                            aria-hidden="true"
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              peerEffectiveStatus === 'online'
                                ? 'bg-[#10B981]'
                                : peerEffectiveStatus === 'away'
                                ? 'bg-amber-400'
                                : peerEffectiveStatus === 'dnd'
                                ? 'bg-[#DC2626]'
                                : 'bg-[#71717A]'
                            }`}
                          />
                          <span
                            className={
                              peerEffectiveStatus === 'online'
                                ? 'text-[#10B981] font-medium'
                                : 'text-[#9E9EA8]'
                            }
                          >
                            {peerStatusLabel}
                          </span>
                        </span>
                      </div>
                    ) : (
                      <p className="text-[11px] sm:text-xs text-neutral-400 font-mono-tabular truncate flex items-center gap-1.5">
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <span className="truncate">{title}</span>
                          {activeChannel && conversation.server_tag && (
                            <ServerTagBadge
                              serverId={conversation.id}
                              serverName={title}
                              label={conversation.server_tag}
                              iconKey={conversation.server_tag_icon_key}
                              iconUrl={conversation.server_tag_icon_url}
                              bgColor={conversation.server_tag_bg_color}
                              textColor={conversation.server_tag_text_color}
                              sizeConfig={conversation.server_tag_size_config}
                              className={`hidden sm:inline-flex ${
                                conversation.server_tag_size_config ? '' : '!text-[9px] !py-[1px] !px-1'
                              }`}
                            />
                          )}
                        </span>
                        <span className="shrink-0">· {subtitle}</span>
                        {activeChannel?.description ? (
                          <span className="hidden sm:inline truncate">· {activeChannel.description}</span>
                        ) : null}
                      </p>
                    )}
                  </>
                )}
              </div>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isPrivateDm && (
              <StreakFlameBadge
                streak={chatStreak}
                reducedMotion={reducedMotion}
                onClick={() => setStreakModalOpen(true)}
              />
            )}

            {isPrivateDm && (
              <button
                type="button"
                onClick={() => {
                  setAttachmentMenuOpen(false);
                  setCallMenuOpen((v) => !v);
                }}
                aria-label="Open call options"
                aria-expanded={callMenuOpen}
                className={`relative min-h-[44px] min-w-[44px] px-3 flex items-center justify-center rounded-2xl border transition-colors cursor-pointer press-scale ${
                  callMenuOpen
                    ? 'bg-[#DC2626] text-white border-[#DC2626]'
                    : 'bg-[#121216] text-white border-white/[0.08] hover:border-[#DC2626]/60'
                }`}
              >
                <Phone className="w-4 h-4" />
                <Plus className="w-3 h-3 -ml-0.5 -mt-2 text-[#DC2626] bg-white rounded-full p-[1px]" />
              </button>
            )}

            {isGroup && (
              <button
                type="button"
                data-testid="server-header-boost-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  triggerOpenServerBoosts();
                }}
                aria-label="Open Server Boosts"
                title="Server Boosts"
                className="min-h-[40px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl bg-white text-black hover:bg-[#E5E5E5] text-xs font-bold transition-colors cursor-pointer press-scale whitespace-nowrap"
              >
                <Zap className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Server Boost</span>
              </button>
            )}

            {isGroup && (
              <button
                type="button"
                onClick={() => setSearchOpen((v) => !v)}
                aria-label="Search messages"
                className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer press-scale ${
                  searchOpen
                    ? 'bg-white text-black border-white'
                    : 'bg-[#161618] text-[#A0A0A0] border-[#2C2C30] hover:bg-[#1E1E22] hover:text-white'
                }`}
              >
                <Search className="w-4 h-4" />
              </button>
            )}

            {isGroup && onOpenCommunityEvents && (
              <button
                type="button"
                onClick={onOpenCommunityEvents}
                aria-label="Community events"
                className="hidden sm:flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl bg-[#161618] border border-[#2C2C30] text-[#A0A0A0] hover:bg-[#1E1E22] hover:text-white cursor-pointer press-scale"
              >
                <CalendarDays className="w-4 h-4" />
              </button>
            )}

            {isGroup && (
              <button
                type="button"
                onClick={() => setPinsOpen((v) => !v)}
                aria-label="Pinned messages"
                className={`min-h-[40px] px-2.5 flex items-center justify-center gap-1 rounded-xl border text-xs font-semibold transition-colors cursor-pointer press-scale ${
                  pinsOpen
                    ? 'bg-white text-black border-white'
                    : 'bg-[#161618] text-[#A0A0A0] border-[#2C2C30] hover:bg-[#1E1E22] hover:text-white'
                }`}
              >
                <Pin className="w-4 h-4" />
                {pinnedMessages.length > 0 && (
                  <span className="font-mono-tabular">{pinnedMessages.length}</span>
                )}
              </button>
            )}

            {isGroup && conversation.voice_room_enabled && (
              <button
                type="button"
                onClick={() => {
                  const voiceCh = groupChannels.find((c) => c.channel_type === 'voice');
                  if (voiceCh) setSelectedVoiceChannelId(voiceCh.id);
                  setGroupView('voiceRoom');
                }}
                aria-label="Open voice room"
                className={`min-h-[40px] px-2.5 rounded-xl border flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer press-scale whitespace-nowrap ${
                  inVoiceRoom
                    ? 'bg-white text-black border-white'
                    : 'bg-[#161618] text-white border-[#2C2C30] hover:bg-[#1E1E22] hover:border-white/40'
                }`}
              >
                <Radio className="w-4 h-4" />
                <span className="hidden sm:inline">{inVoiceRoom ? 'In VC' : 'Voice Room'}</span>
                {uniqueVoiceParticipants.length > 0 && (
                  <span className="font-mono-tabular">{uniqueVoiceParticipants.length}</span>
                )}
              </button>
            )}

            {isGroup && activeChannel && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setChannelNotifyMenuOpen((v) => !v)}
                  aria-label="Channel notification preferences"
                  className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer press-scale ${
                    activeChannelNotifyLevel === 'mute' || activeChannelNotifyLevel === 'nothing'
                      ? 'bg-white text-black border-white'
                      : 'bg-[#161618] text-[#A0A0A0] border-[#2C2C30] hover:bg-[#1E1E22] hover:text-white'
                  }`}
                >
                  {activeChannelNotifyLevel === 'mute' || activeChannelNotifyLevel === 'nothing' ? (
                    <BellOff className="w-4 h-4" />
                  ) : (
                    <Bell className="w-4 h-4" />
                  )}
                </button>
                {channelNotifyMenuOpen && (
                  <div
                    role="menu"
                    className="absolute end-0 mt-1.5 w-52 rounded-2xl bg-[#141418] border border-white/15 shadow-2xl p-1.5 z-40 space-y-0.5"
                  >
                    {(
                      [
                        { id: 'all', label: 'All Messages' },
                        { id: 'mentions', label: 'Mentions Only' },
                        { id: 'nothing', label: 'Nothing' },
                        { id: 'mute', label: 'Mute Channel' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={savingChannelNotify}
                        onClick={() => void handleSetChannelNotify(activeChannel.id, opt.id)}
                        className={`w-full px-3 py-2 rounded-xl text-start text-xs font-semibold flex items-center justify-between cursor-pointer ${
                          activeChannelNotifyLevel === opt.id
                            ? 'bg-white text-black'
                            : 'text-zinc-200 hover:bg-white/10'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {activeChannelNotifyLevel === opt.id && (
                          <span className="text-[10px] font-bold">Active</span>
                        )}
                      </button>
                    ))}
                    {activeChannelNotifyLevel === 'mute' && (
                      <button
                        type="button"
                        disabled={savingChannelNotify}
                        onClick={() =>
                          void handleSetChannelNotify(activeChannel.id, { action: 'unmute' })
                        }
                        className="w-full px-3 py-2 rounded-xl text-start text-xs font-semibold text-white bg-white/10 hover:bg-white/20 cursor-pointer mt-1"
                      >
                        Unmute (Restore Previous)
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {isGroup && activeChannel && (
              <button
                type="button"
                onClick={() =>
                  setGroupReportTarget({
                    targetType: 'channel',
                    targetLabel: `#${activeChannel.name}`,
                    targetChannelId: activeChannel.id,
                  })
                }
                aria-label="Report channel"
                title="Report channel"
                className="hidden sm:flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl bg-[#161618] border border-[#2C2C30] text-[#A0A0A0] hover:bg-[#1E1E22] hover:text-red-400 cursor-pointer press-scale"
              >
                <Flag className="w-4 h-4" />
              </button>
            )}

            {showSettingsButton && (
              <button
                type="button"
                onClick={() => onOpenGroupSettings()}
                aria-label="Group info and settings"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-[#161618] border border-[#2C2C30] text-[#A0A0A0] hover:bg-[#1E1E22] hover:text-white hover:border-white/40 cursor-pointer press-scale"
              >
                <Settings className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

      {inactiveWarningText && activeChannel && (
        <div
          role="status"
          className="px-4 py-2 bg-[#16140F] border-b border-amber-400/25 text-xs text-amber-200 flex items-center justify-between gap-2 shrink-0"
        >
          <span className="flex items-center gap-2 min-w-0 truncate">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">{inactiveWarningText}</span>
          </span>
          <button
            type="button"
            onClick={() =>
              setInactiveWarningDismissed((prev) => ({ ...prev, [activeChannel.id]: true }))
            }
            className="text-[11px] font-semibold text-amber-300 hover:text-white cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search Bar */}
      <AnimatePresence>
        {searchOpen && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: reducedMotion ? 0 : 0.16 }}
            className="px-4 py-2.5 bg-[#000000] border-b border-[#303030] flex items-center gap-2 shrink-0"
          >
            <Search className="w-4 h-4 text-[#A0A0A0] shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search message history..."
              className="flex-1 bg-transparent text-sm text-white placeholder:text-[#777777] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-xs text-[#B3B3B3] hover:text-white cursor-pointer px-2 py-1"
              >
                Clear
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pinned Messages Drawer */}
      <AnimatePresence>
        {isGroup && pinsOpen && (
          <motion.section
            aria-label="Pinned messages"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: reducedMotion ? 0 : 0.16 }}
            className="px-4 py-3 bg-[#101013] border-b border-white/20 max-h-56 smooth-scroll-y space-y-2 shrink-0"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Pin className="w-4 h-4 text-white" />
                <span className="font-display text-xs font-bold text-white">
                  Pinned Messages ({pinnedMessages.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPinsOpen(false)}
                className="text-xs text-[#B3B3B3] hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>
            {pinnedMessages.length === 0 ? (
              <p className="text-xs text-[#777777]">
                No pinned messages in this channel yet. Staff can pin important squad updates.
              </p>
            ) : (
              pinnedMessages.map((pm) => (
                <div
                  key={pm.id}
                  className="p-2.5 rounded-xl bg-black border border-white/12 flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => {
                      scrollToMessage(pm.id);
                      setPinsOpen(false);
                    }}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <p className="text-xs font-semibold text-white truncate">
                      {pm.sender?.display_name || 'Player'}
                    </p>
                    <p className="text-xs text-[#B3B3B3] truncate">
                      {pm.content || pm.attachment_name || 'Attachment'}
                    </p>
                  </button>
                  {isStaff && onTogglePinMessage && (
                    <button
                      type="button"
                      onClick={() => void onTogglePinMessage(pm.id)}
                      className="px-2.5 py-1 rounded-lg bg-[#181818] border border-white/12 text-[11px] text-[#B3B3B3] hover:text-white cursor-pointer shrink-0"
                    >
                      Unpin
                    </button>
                  )}
                </div>
              ))
            )}
          </motion.section>
        )}
      </AnimatePresence>

      {/* Persistent Active Voice Room Bar while chatting in a channel (Phase 11) */}
      <AnimatePresence>
        {isGroup && inVoiceRoom && (
          <motion.section
            aria-label="Active Voice Room"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: reducedMotion ? 0 : 0.18 }}
            className="px-4 py-2.5 bg-[#101013] border-b border-white/15 shrink-0 flex flex-wrap items-center justify-between gap-2"
          >
            <button
              type="button"
              onClick={() => setGroupView('voiceRoom')}
              className="flex items-center gap-2 text-left cursor-pointer hover:opacity-90 min-w-0"
            >
              <span className="w-2 h-2 rounded-full bg-white animate-pulse shrink-0" />
              <Volume2 className="w-4 h-4 text-white shrink-0" />
              <span className="text-xs font-bold text-white truncate">
                Voice Connected · {uniqueVoiceParticipants.length} active
              </span>
              <span className="text-[11px] text-neutral-400 underline underline-offset-2 shrink-0">
                Return to VC
              </span>
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`min-h-[34px] px-2.5 rounded-xl text-xs font-medium flex items-center gap-1 border cursor-pointer press-scale ${
                  isMuted ? 'bg-white text-black border-white' : 'bg-[#18181B] text-white border-white/15'
                }`}
              >
                {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={onToggleDeafen}
                aria-label={isDeafened ? 'Undeafen audio' : 'Deafen audio'}
                className={`min-h-[34px] px-2.5 rounded-xl text-xs font-medium flex items-center gap-1 border cursor-pointer press-scale ${
                  isDeafened ? 'bg-white text-black border-white' : 'bg-[#18181B] text-white border-white/15'
                }`}
              >
                {isDeafened ? <HeadphoneOff className="w-3.5 h-3.5" /> : <Headphones className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => void onLeaveVoice()}
                className="min-h-[34px] px-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer press-scale"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                <span>Leave</span>
              </button>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Scrollable Message History */}
      <div
        ref={scrollContainerRef}
        className={`flex-1 smooth-scroll-y px-3 sm:px-6 py-4 space-y-3 ${
          chatBg.mode === 'custom' &&
          chatBg.url &&
          (isSafeMediaUrl(chatBg.url) || /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(chatBg.url))
            ? 'bg-black bg-cover bg-center bg-no-repeat'
            : ''
        }`}
        style={
          chatBg.mode === 'custom' &&
          chatBg.url &&
          (isSafeMediaUrl(chatBg.url) || /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(chatBg.url))
            ? {
                backgroundImage: `linear-gradient(rgba(0,0,0,0.58), rgba(0,0,0,0.68)), url(${JSON.stringify(
                  chatBg.url
                )})`,
              }
            : undefined
        }
      >
        {hasMoreMessages && (
          <div className="flex justify-center pb-2">
            <button
              type="button"
              onClick={() => void onLoadOlder()}
              className="px-4 py-2 rounded-xl bg-[#111111] hover:bg-[#181818] border border-[#292929] text-xs text-[#B3B3B3] hover:text-white cursor-pointer press-scale"
            >
              Load older messages
            </button>
          </div>
        )}

        {loadingMessages && messages.length === 0 ? (
          <div className="space-y-3 py-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-16 rounded-2xl fc-skeleton border border-[#292929]" />
            ))}
          </div>
        ) : filteredMessages.length === 0 ? (
          <div className="py-16 text-center space-y-3">
            {isPrivateDm && effectivePeer ? (
              <div className="flex flex-col items-center space-y-3">
                <Avatar
                  src={effectivePeer.avatar_url}
                  name={effectivePeer.display_name || effectivePeer.username || 'Player'}
                  size="xl"
                  shape="circle"
                  status={peerEffectiveStatus}
                  showStatus
                  decorationId={effectivePeer.equipped_decoration_id}
                />
                <div className="space-y-1">
                  <p className="font-display text-lg font-bold text-white">
                    {searchQuery ? 'No matching messages' : 'Start your conversation'}
                  </p>
                  <p className="text-xs text-[#9E9EA8]">
                    {searchQuery ? 'Try a different keyword.' : 'No messages yet. Say hello!'}
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <p className="font-display text-base font-semibold text-white">
                  {searchQuery
                    ? 'No matching messages'
                    : activeChannel
                    ? `Welcome to #${activeChannel.name}`
                    : 'Start your conversation'}
                </p>
                <p className="text-xs text-[#B3B3B3]">
                  {searchQuery
                    ? 'Try a different keyword.'
                    : activeChannel?.description || 'No messages yet. Say hello!'}
                </p>
              </div>
            )}
          </div>
        ) : (
          filteredMessages.map((msg) => {
            if (msg.message_type === 'system') {
              return (
                <div
                  key={msg.id}
                  className="text-center text-[11px] text-[#777777] py-1 font-mono-tabular"
                >
                  {msg.sender?.display_name ? `${msg.sender.display_name} · ` : ''}
                  {msg.content}
                </div>
              );
            }

            if (msg.message_type === 'poll' && (msg.poll_id || msg.poll?.id)) {
              const isOwnPoll = msg.sender_id === currentUser.id;
              return (
                <div
                  key={msg.id}
                  data-message-id={msg.id}
                  className={`flex gap-2.5 ${isOwnPoll ? 'flex-row-reverse' : 'flex-row'}`}
                >
                  <div className="self-start shrink-0 px-0.5 pt-0.5">
                    <Avatar
                      src={isOwnPoll ? currentUser.avatar_url : msg.sender?.avatar_url}
                      name={isOwnPoll ? currentUser.display_name : msg.sender?.display_name || 'Member'}
                      size="xs"
                      shape="circle"
                      decorationId={isOwnPoll ? currentUser.equipped_decoration_id : msg.sender?.equipped_decoration_id}
                    />
                  </div>
                  <div className={`min-w-0 flex-1 flex flex-col ${isOwnPoll ? 'items-end' : 'items-start'}`}>
                    <div className="mb-1 flex items-center gap-2 text-[11px] text-white/60">
                      <span className="font-semibold text-white/85">
                        {isOwnPoll ? currentUser.display_name : msg.sender?.display_name || 'Member'}
                      </span>
                      <span className="font-mono-tabular">{formatClockTime(msg.created_at)}</span>
                    </div>
                    <Suspense fallback={null}>
                      <PollCard
                        pollId={msg.poll_id || msg.poll?.id}
                        initialPoll={msg.poll ?? null}
                      />
                    </Suspense>
                  </div>
                </div>
              );
            }

            const isOwn = msg.sender_id === currentUser.id;
            const isDeleted = Boolean(msg.deleted_at);
            const isAnnouncementMsg = msg.message_type === 'announcement';
            const canDelete = isOwn || (isGroup && canDeleteOthers);

            const groupedReactions = (msg.reactions ?? []).reduce<
              Record<string, { count: number; mine: boolean }>
            >((acc, r) => {
              if (!acc[r.emoji]) acc[r.emoji] = { count: 0, mine: false };
              acc[r.emoji].count += 1;
              if (r.user_id === currentUser.id) acc[r.emoji].mine = true;
              return acc;
            }, {});

            const seenState = computeMessageSeenState(msg, currentUser.id, conversation);

            return (
              <motion.div
                key={msg.id}
                data-message-id={msg.id}
                ref={(el) => {
                  messageRefs.current[msg.id] = el;
                }}
                initial={reducedMotion ? false : { opacity: 0, y: 10, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                className={`flex gap-2.5 group ${isOwn ? 'flex-row-reverse' : 'flex-row'}`}
              >
                {isOwn ? (
                  <div className="self-start shrink-0 px-0.5 pt-0.5">
                    <Avatar
                      src={currentUser.avatar_url}
                      name={currentUser.display_name}
                      size="xs"
                      shape="circle"
                      decorationId={currentUser.equipped_decoration_id}
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (isGroup) setSelectedMemberUserId(msg.sender_id);
                      else if (msg.sender) onOpenProfile(msg.sender);
                    }}
                    className="self-start cursor-pointer shrink-0 px-0.5 pt-0.5"
                  >
                    <Avatar
                      src={msg.sender?.avatar_url ?? effectivePeer?.avatar_url}
                      name={msg.sender?.display_name || title || 'Player'}
                      size="xs"
                      shape="circle"
                      decorationId={
                        msg.sender?.equipped_decoration_id ?? effectivePeer?.equipped_decoration_id
                      }
                    />
                  </button>
                )}

                <div
                  className={`max-w-[80%] sm:max-w-[68%] flex flex-col ${
                    isOwn ? 'items-end' : 'items-start'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5 mb-1 px-1 text-[11px] text-[#777777]">
                    {!isOwn && (() => {
                      const senderMember = isGroup
                        ? conversation.members?.find((m) => m.user_id === msg.sender_id)
                        : undefined;
                      const customRole =
                        senderMember?.custom_role ||
                        (senderMember?.custom_role_id
                          ? groupRoles.find((r) => r.id === senderMember.custom_role_id)
                          : undefined);
                      const displaySenderName =
                        senderMember?.nickname || msg.sender?.display_name || title || 'Player';
                      return (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              if (isGroup) setSelectedMemberUserId(msg.sender_id);
                              else if (msg.sender) onOpenProfile(msg.sender);
                            }}
                            className="font-semibold text-white hover:underline cursor-pointer"
                          >
                            {displaySenderName}
                          </button>
                          <StaffTeamBadge
                            isStaff={msg.sender?.is_staff}
                            label={msg.sender?.staff_badge_label}
                            compact
                          />
                          <ProfileTagBadge profile={msg.sender} compact />
                          {isGroup && senderMember?.is_verified && (
                            <VerifiedMemberBadge className="w-3.5 h-3.5" />
                          )}
                          {isGroup && senderMember && (customRole || senderMember.role !== 'member') && (
                            <RoleBadge
                              role={customRole}
                              fallbackRole={senderMember.role}
                              compact
                            />
                          )}
                        </>
                      );
                    })()}
                    {isAnnouncementMsg && (
                      <span
                        className={`${
                          isGroup ? 'text-white' : 'text-[#FF3333]'
                        } font-semibold inline-flex items-center gap-1`}
                      >
                        <Megaphone className="w-3 h-3" />
                        Announcement
                      </span>
                    )}
                    {msg.pinned_at && !isDeleted && (
                      <span
                        className={`${
                          isGroup ? 'text-white' : 'text-[#FF3333]'
                        } font-semibold inline-flex items-center gap-1`}
                      >
                        <Pin className="w-3 h-3" />
                        Pinned
                      </span>
                    )}
                    <span className="font-mono-tabular">{formatClockTime(msg.created_at)}</span>
                    {msg.edited_at && !isDeleted && <span>· edited</span>}
                  </div>

                  {msg.forwarded_from_name && !isDeleted && (
                    <div className="mb-1 px-2 text-[11px] text-[#B3B3B3] flex items-center gap-1">
                      <Forward className={`w-3 h-3 ${isGroup ? 'text-white' : 'text-[#FF3333]'}`} />
                      <span>Forwarded from {msg.forwarded_from_name}</span>
                    </div>
                  )}

                  {msg.reply_to && !isDeleted && (
                    <button
                      type="button"
                      onClick={() => scrollToMessage(msg.reply_to!.id)}
                      className="mb-1 px-3 py-1.5 rounded-xl bg-[#111111] border border-white/[0.08] text-left text-[11px] text-[#B3B3B3] hover:border-white/40 max-w-full truncate cursor-pointer"
                    >
                      <span className="text-white font-semibold mr-1.5">
                        {msg.reply_to.sender?.display_name || 'Reply'}:
                      </span>
                      <span>
                        {msg.reply_to.content || msg.reply_to.attachment_name || 'Media'}
                      </span>
                    </button>
                  )}

                  {/* Message Bubble */}
                  <div
                    role="button"
                    tabIndex={0}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (!isDeleted) setActiveActionMsg(msg);
                    }}
                    onClick={() => {
                      if (!isDeleted) setActiveActionMsg(msg);
                    }}
                    className={`rounded-[20px] px-3.5 py-2.5 text-sm leading-relaxed border cursor-pointer select-text ${
                      isAnnouncementMsg
                        ? isGroup
                          ? 'bg-[#151518] border-white/35 text-white'
                          : 'bg-[#181818] border-[#DC2626]/60 text-white'
                        : isOwn
                        ? 'rounded-br-md bg-[#1B1B22] border-white/20 text-white shadow-[0_6px_18px_rgba(0,0,0,0.45)]'
                        : 'rounded-bl-md bg-[#111114] border-white/[0.08] text-white'
                    }`}
                  >
                    {isDeleted ? (
                      <p className="italic text-xs text-[#777777]">Message deleted</p>
                    ) : editingMsgId === msg.id ? (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          await onEditMessage(msg.id, editingText);
                          setEditingMsgId(null);
                        }}
                        className="flex items-center gap-2 min-w-[220px]"
                      >
                        <input
                          type="text"
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          autoFocus
                          className="flex-1 bg-black border border-[#292929] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-white"
                        />
                        <button
                          type="submit"
                          className="px-2.5 py-1.5 rounded-lg fc-btn-primary text-xs font-semibold cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMsgId(null)}
                          className="px-2 py-1.5 text-xs text-[#B3B3B3] hover:text-white cursor-pointer"
                        >
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <>
                        {msg.attachment_url && isSafeMediaUrl(msg.attachment_url) && (
                          <div className="mb-2">
                            {msg.message_type === 'video' ? (
                              <ChatVideoMessage
                                message={msg}
                                src={msg.attachment_url}
                                reducedMotion={reducedMotion}
                                onForwardMessage={onForwardMessage}
                                onOpenFullscreen={(payload) => {
                                  if (onOpenFullscreenVideo) {
                                    onOpenFullscreenVideo(payload);
                                  } else {
                                    onPreviewMedia(payload.url, msg.attachment_name || 'Video');
                                  }
                                }}
                              />
                            ) : msg.message_type === 'voice' ? (
                              <VoiceMessageBubble
                                messageId={msg.id}
                                src={msg.attachment_url}
                                durationSeconds={msg.duration_seconds}
                                waveformPeaks={msg.waveform_peaks}
                                isOwn={isOwn}
                                reducedMotion={reducedMotion}
                              />
                            ) : msg.message_type === 'file' ? (
                              <a
                                href={msg.attachment_url}
                                download={msg.attachment_name || 'attachment'}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`flex items-center justify-between gap-3 p-3 rounded-xl bg-black border border-[#292929] transition-colors min-w-[220px] ${
                                  isGroup ? 'hover:border-white/45' : 'hover:border-[#DC2626]/60'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div
                                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                                      isGroup
                                        ? 'bg-white/10 border-white/20'
                                        : 'bg-[#DC2626]/15 border-[#DC2626]/35'
                                    }`}
                                  >
                                    <FileText className={`w-4 h-4 ${isGroup ? 'text-white' : 'text-[#FF3333]'}`} />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-white truncate">
                                      {msg.attachment_name || 'Document'}
                                    </p>
                                    <p className="text-[11px] font-mono-tabular text-[#B3B3B3]">
                                      {formatBytes(msg.attachment_size)}
                                    </p>
                                  </div>
                                </div>
                                <Download className="w-4 h-4 text-white shrink-0" />
                              </a>
                            ) : msg.message_type === 'sticker' ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onPreviewMedia(
                                    msg.attachment_url!,
                                    msg.attachment_name || 'Sticker'
                                  );
                                }}
                                className="block cursor-pointer overflow-hidden rounded-2xl bg-transparent max-w-[160px]"
                              >
                                <MediaAssetRenderer
                                  src={msg.attachment_url}
                                  alt={msg.attachment_name || 'Sticker'}
                                  kind="sticker"
                                  className="w-32 h-32 inline-flex bg-transparent"
                                />
                              </button>
                            ) : msg.message_type === 'gif' ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onPreviewMedia(
                                    msg.attachment_url!,
                                    msg.attachment_name || 'GIF'
                                  );
                                }}
                                className="block cursor-pointer overflow-hidden rounded-2xl max-w-[260px]"
                              >
                                <MediaAssetRenderer
                                  src={msg.attachment_url}
                                  alt={msg.attachment_name || 'GIF'}
                                  kind="attachment"
                                  className="w-full max-w-[260px] max-h-60 inline-flex rounded-2xl overflow-hidden"
                                />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onPreviewMedia(
                                    msg.attachment_url!,
                                    msg.attachment_name || 'Attachment'
                                  );
                                }}
                                className="block cursor-pointer overflow-hidden rounded-xl"
                              >
                                <img
                                  src={msg.attachment_url}
                                  alt={msg.attachment_name || 'Attachment'}
                                  loading="lazy"
                                  decoding="async"
                                  referrerPolicy="no-referrer"
                                  className="max-h-64 w-auto object-cover rounded-xl"
                                />
                              </button>
                            )}
                          </div>
                        )}

                        {msg.content && (() => {
                          const inviteTokens = extractInviteTokensFromText(msg.content);
                          const standaloneInvite = isStandaloneInviteMessage(msg.content, inviteTokens);
                          const parsed = parseMessageExpressions(msg.content, expressionLookup);

                          const inviteCardsNode =
                            inviteTokens.length > 0 ? (
                              <div className={standaloneInvite ? 'space-y-2' : 'mt-2.5 space-y-2'}>
                                {inviteTokens.map((tok) => (
                                  <ServerInviteCard
                                    key={`${msg.id}-inv-${tok}`}
                                    token={tok}
                                    onJoinedServer={(joinedGroupId) => {
                                      if (onOpenConversation) {
                                        onOpenConversation(joinedGroupId);
                                      }
                                    }}
                                  />
                                ))}
                              </div>
                            ) : null;

                          if (standaloneInvite && inviteCardsNode) {
                            return inviteCardsNode;
                          }

                          if (parsed.expressionCount === 0) {
                            return (
                              <>
                                <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                                {inviteCardsNode}
                              </>
                            );
                          }
                          if (parsed.isStandaloneSticker) {
                            const stickerToken = parsed.tokens[0];
                            if (stickerToken && stickerToken.type === 'sticker') {
                              return (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onPreviewMedia(stickerToken.item.url, stickerToken.name);
                                  }}
                                  className="block cursor-pointer overflow-hidden rounded-2xl bg-transparent"
                                >
                                  <MediaAssetRenderer
                                    src={stickerToken.item.url}
                                    alt={stickerToken.name}
                                    kind="sticker"
                                    className="w-32 h-32 inline-flex bg-transparent"
                                  />
                                </button>
                              );
                            }
                          }
                          const largeEmoji = parsed.isOnlyExpressions && parsed.expressionCount <= 3;
                          return (
                            <>
                              <p className="whitespace-pre-wrap break-words leading-relaxed">
                                {parsed.tokens.map((tok, idx) => {
                                  if (tok.type === 'text') {
                                    return <React.Fragment key={idx}>{tok.value}</React.Fragment>;
                                  }
                                  if (tok.type === 'sticker') {
                                    return (
                                      <MediaAssetRenderer
                                        key={`${tok.item.id}-${idx}`}
                                        src={tok.item.url}
                                        alt={`:${tok.name}:`}
                                        kind="sticker"
                                        className="w-24 h-24 inline-flex align-middle mx-0.5 bg-transparent"
                                      />
                                    );
                                  }
                                  return (
                                    <MediaAssetRenderer
                                      key={`${tok.item.id}-${idx}`}
                                      src={tok.item.thumbnail_url || tok.item.url}
                                      alt={`:${tok.name}:`}
                                      kind="emoji"
                                      fallbackLabel={`:${tok.name}:`}
                                      className={
                                        largeEmoji
                                          ? 'w-10 h-10 inline-flex align-middle mx-0.5'
                                          : 'w-6 h-6 inline-flex align-middle mx-0.5 -mt-0.5'
                                      }
                                    />
                                  );
                                })}
                              </p>
                              {inviteCardsNode}
                            </>
                          );
                        })()}
                      </>
                    )}
                  </div>

                  {/* Outgoing Message Delivery & Read Status Indicator */}
                  {isOwn && !isDeleted && (() => {
                    const delivery = seenState.seen
                      ? 'read'
                      : deriveMessageDeliveryStatus(msg, currentUser.id);
                    if (delivery === 'read') {
                      return (
                        <div
                          data-testid="message-seen-indicator"
                          aria-label="Seen"
                          title={
                            seenState.seenAt
                              ? `Seen at ${formatClockTime(seenState.seenAt)}`
                              : 'Seen'
                          }
                          className="mt-1 mr-1 flex items-center justify-end gap-1 text-[10px] font-medium text-[#60A5FA]/90 leading-none select-none"
                        >
                          <span>Seen</span>
                          <CheckCheck className="w-3 h-3 text-[#60A5FA]" aria-hidden="true" />
                        </div>
                      );
                    }
                    if (delivery === 'failed') {
                      return (
                        <button
                          type="button"
                          onClick={() => void onRetryMessage?.(msg)}
                          className="mt-1 mr-1 flex items-center justify-end gap-1 text-[10px] font-semibold text-[#F87171] hover:text-[#FCA5A5] leading-none cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Failed · Retry</span>
                        </button>
                      );
                    }
                    if (delivery === 'sending') {
                      return (
                        <div className="mt-1 mr-1 flex items-center justify-end gap-1 text-[10px] text-[#9CA3AF] leading-none select-none">
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          <span>Sending...</span>
                        </div>
                      );
                    }
                    if (delivery === 'sent') {
                      return (
                        <div className="mt-1 mr-1 flex items-center justify-end gap-1 text-[10px] text-[#9CA3AF] leading-none select-none">
                          <Check className="w-3 h-3" aria-hidden="true" />
                          <span>Sent</span>
                        </div>
                      );
                    }
                    return (
                      <div className="mt-1 mr-1 flex items-center justify-end gap-1 text-[10px] text-[#9CA3AF]/90 leading-none select-none">
                        <CheckCheck className="w-3 h-3" aria-hidden="true" />
                        <span>Delivered</span>
                      </div>
                    );
                  })()}

                  {/* Reactions Displayed Under Message */}
                  {!isDeleted && Object.keys(groupedReactions).length > 0 && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {Object.entries(groupedReactions).map(([emoji, info]) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => void onToggleReaction(msg.id, emoji)}
                          className={`px-2 py-0.5 rounded-lg text-xs border flex items-center gap-1 cursor-pointer press-scale ${
                            info.mine
                              ? isGroup
                                ? 'bg-white border-white text-black font-semibold'
                                : 'bg-[#DC2626] border-[#DC2626] text-white font-semibold'
                              : 'bg-[#111111] border-[#292929] text-[#B3B3B3] hover:text-white'
                          }`}
                        >
                          <span>{emoji}</span>
                          <span className="font-mono-tabular text-[11px]">{info.count}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Inline Report Modal Sheet (DMs fallback only; Groups use rich ReportModal) */}
      {!isGroup && reportingMsg && onReportMessage && (
        <div
          className={`px-4 py-3 bg-[#111111] border-t shrink-0 ${
            isGroup ? 'border-white/25' : 'border-[#DC2626]/50'
          }`}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (reportReason.trim().length < 4) return;
              setSubmittingReport(true);
              try {
                await onReportMessage(reportingMsg, reportReason.trim());
                setReportingMsg(null);
                setReportReason('');
              } finally {
                setSubmittingReport(false);
              }
            }}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <span className={`text-xs font-semibold shrink-0 ${isGroup ? 'text-white' : 'text-[#FF3333]'}`}>
              Report {reportingMsg.sender?.display_name || 'message'}:
            </span>
            <input
              type="text"
              required
              minLength={4}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Explain the issue for group moderators..."
              className={`flex-1 min-h-[38px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-white focus:outline-none ${
                isGroup ? 'focus:border-white' : 'focus:border-[#DC2626]'
              }`}
            />
            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                disabled={submittingReport}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  isGroup ? 'bg-white text-black' : 'bg-[#DC2626] text-white'
                }`}
              >
                {submittingReport ? 'Sending...' : 'Submit Report'}
              </button>
              <button
                type="button"
                onClick={() => setReportingMsg(null)}
                className="min-h-[38px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-[#B3B3B3] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Typing Indicator */}
      <AnimatePresence>
        {typingUsers.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            className="px-4 py-1.5 flex items-center gap-2 text-xs text-white bg-black shrink-0"
          >
            <div className="flex items-center gap-1">
              <span className={`w-1.5 h-1.5 rounded-full typing-dot ${isGroup ? 'bg-white' : 'bg-[#FF3333]'}`} />
              <span className={`w-1.5 h-1.5 rounded-full typing-dot typing-dot-2 ${isGroup ? 'bg-white' : 'bg-[#FF3333]'}`} />
              <span className={`w-1.5 h-1.5 rounded-full typing-dot typing-dot-3 ${isGroup ? 'bg-white' : 'bg-[#FF3333]'}`} />
            </div>
            <span className="text-[#B3B3B3]">
              {typingUsers.join(', ')} {typingUsers.length === 1 ? 'is' : 'are'} typing...
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Call Menu Popup (Near Bottom) */}
      <AnimatePresence>
        {isPrivateDm && callMenuOpen && (
          <motion.div
            key="dm-call-menu"
            role="dialog"
            aria-label="Call options menu"
            initial={reducedMotion ? false : { opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: 10, scale: 0.96 }}
            transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="mx-3 sm:mx-5 mb-2 ml-auto w-72 rounded-2xl bg-[#111114]/95 backdrop-blur-xl border border-white/[0.08] shadow-[0_20px_50px_rgba(0,0,0,0.85)] p-2 z-30 shrink-0"
          >
            <div className="px-2.5 py-1.5 flex items-center justify-between border-b border-white/[0.08] mb-1.5">
              <span className="text-xs font-display font-bold text-white">Start a Call</span>
              <button
                type="button"
                onClick={() => {
                  setCallMenuOpen(false);
                }}
                aria-label="Close call menu"
                className="p-1 rounded-lg text-[#9E9EA8] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setCallMenuOpen(false);
                  if (effectivePeer) {
                    void callManager.startCall(currentUser, effectivePeer, 'voice');
                  }
                }}
                className="w-full min-h-[44px] px-3 rounded-xl hover:bg-[#18181D] border border-transparent hover:border-white/20 flex items-center justify-between gap-2.5 text-left cursor-pointer press-scale transition-colors"
              >
                <span className="flex items-center gap-2.5 text-sm font-medium text-white">
                  <span className="w-8 h-8 rounded-xl bg-[#1A1A20] border border-white/[0.08] flex items-center justify-center text-white">
                    <Mic className="w-4 h-4 text-white" />
                  </span>
                  <span className="text-white">Voice Call</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCallMenuOpen(false);
                  if (effectivePeer) {
                    void callManager.startCall(currentUser, effectivePeer, 'video');
                  }
                }}
                className="w-full min-h-[44px] px-3 rounded-xl hover:bg-[#18181D] border border-transparent hover:border-white/20 flex items-center justify-between gap-2.5 text-left cursor-pointer press-scale transition-colors"
              >
                <span className="flex items-center gap-2.5 text-sm font-medium text-white">
                  <span className="w-8 h-8 rounded-xl bg-[#1A1A20] border border-white/[0.08] flex items-center justify-center text-white">
                    <Video className="w-4 h-4 text-white" />
                  </span>
                  <span className="text-white">Video Call</span>
                </span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Message Action Sheet / Popup Modal */}
      <AnimatePresence>
        {activeActionMsg && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              transition={{ duration: reducedMotion ? 0 : 0.16 }}
              className="w-full max-w-sm rounded-3xl bg-[#121216] border border-white/[0.12] shadow-[0_25px_60px_rgba(0,0,0,0.9)] p-4 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
                <div className="min-w-0 pr-2">
                  <p className="text-xs font-semibold text-white truncate">
                    {activeActionMsg.sender?.display_name || 'Player'}
                  </p>
                  <p className="text-xs text-[#9E9EA8] truncate">
                    {activeActionMsg.content || activeActionMsg.attachment_name || 'Attachment'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveActionMsg(null)}
                  aria-label="Close action menu"
                  className="p-1.5 rounded-xl text-[#9E9EA8] hover:text-white hover:bg-[#1C1C22] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Quick Reactions */}
              <div className="flex items-center justify-between gap-1 p-2 rounded-2xl bg-[#0A0A0C] border border-white/[0.08]">
                {QUICK_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      void onToggleReaction(activeActionMsg.id, emoji);
                      setActiveActionMsg(null);
                    }}
                    className="w-10 h-10 rounded-xl hover:bg-[#1E1E26] flex items-center justify-center text-lg cursor-pointer press-scale transition-colors"
                  >
                    {emoji}
                  </button>
                ))}
              </div>

              {/* Actions List */}
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setReplyTo(activeActionMsg);
                    setActiveActionMsg(null);
                  }}
                  className="w-full min-h-[42px] px-3 rounded-xl hover:bg-[#1A1A20] text-xs font-semibold text-white flex items-center gap-2.5 cursor-pointer press-scale transition-colors"
                >
                  <Reply className="w-4 h-4 text-[#9E9EA8]" />
                  <span>Reply</span>
                </button>

                {onForwardMessage && (
                  <button
                    type="button"
                    onClick={() => {
                      onForwardMessage(activeActionMsg);
                      setActiveActionMsg(null);
                    }}
                    className="w-full min-h-[42px] px-3 rounded-xl hover:bg-[#1A1A20] text-xs font-semibold text-white flex items-center gap-2.5 cursor-pointer press-scale transition-colors"
                  >
                    <Forward className="w-4 h-4 text-[#9E9EA8]" />
                    <span>Forward Message</span>
                  </button>
                )}

                {activeActionMsg.content && (
                  <button
                    type="button"
                    onClick={() => {
                      handleCopyMessage(activeActionMsg);
                      setActiveActionMsg(null);
                    }}
                    className="w-full min-h-[42px] px-3 rounded-xl hover:bg-[#1A1A20] text-xs font-semibold text-white flex items-center gap-2.5 cursor-pointer press-scale transition-colors"
                  >
                    <Copy className="w-4 h-4 text-[#9E9EA8]" />
                    <span>Copy Text</span>
                  </button>
                )}

                {isGroup && isStaff && onTogglePinMessage && (
                  <button
                    type="button"
                    onClick={() => {
                      void onTogglePinMessage(activeActionMsg.id);
                      setActiveActionMsg(null);
                    }}
                    className="w-full min-h-[42px] px-3 rounded-xl hover:bg-[#1A1A20] text-xs font-semibold text-white flex items-center gap-2.5 cursor-pointer press-scale transition-colors"
                  >
                    <Pin className="w-4 h-4 text-white" />
                    <span>{activeActionMsg.pinned_at ? 'Unpin Message' : 'Pin Message'}</span>
                  </button>
                )}

                {activeActionMsg.sender_id === currentUser.id && activeActionMsg.content && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMsgId(activeActionMsg.id);
                      setEditingText(activeActionMsg.content);
                      setActiveActionMsg(null);
                    }}
                    className="w-full min-h-[42px] px-3 rounded-xl hover:bg-[#1A1A20] text-xs font-semibold text-white flex items-center gap-2.5 cursor-pointer press-scale transition-colors"
                  >
                    <Pencil className="w-4 h-4 text-[#9E9EA8]" />
                    <span>Edit Message</span>
                  </button>
                )}

                {activeActionMsg.sender_id !== currentUser.id && onReportMessage && (
                  <button
                    type="button"
                    onClick={() => {
                      setReportingMsg(activeActionMsg);
                      setReportReason('');
                      setActiveActionMsg(null);
                    }}
                    className={`w-full min-h-[42px] px-3 rounded-xl hover:bg-[#1A1A20] text-xs font-semibold flex items-center gap-2.5 cursor-pointer press-scale transition-colors ${
                      isGroup ? 'text-neutral-200' : 'text-[#FF3333]'
                    }`}
                  >
                    <Flag className={`w-4 h-4 ${isGroup ? 'text-neutral-200' : 'text-[#FF3333]'}`} />
                    <span>Report Message</span>
                  </button>
                )}

                {(activeActionMsg.sender_id === currentUser.id || (isGroup && canDeleteOthers)) && (
                  <button
                    type="button"
                    onClick={() => {
                      void onDeleteMessage(activeActionMsg.id);
                      setActiveActionMsg(null);
                    }}
                    className={`w-full min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center gap-2.5 cursor-pointer press-scale transition-colors ${
                      isGroup
                        ? 'hover:bg-white/10 text-neutral-300'
                        : 'hover:bg-[#FF3333]/15 text-[#FF3333]'
                    }`}
                  >
                    <Trash2 className={`w-4 h-4 ${isGroup ? 'text-neutral-300' : 'text-[#FF3333]'}`} />
                    <span>Delete Message</span>
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Composer */}
      <footer
        className={`relative p-3 sm:p-4 border-t shrink-0 ${
          isGroup
            ? 'pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:pb-4 border-white/12 bg-[#08080A]'
            : 'pb-[max(5.25rem,calc(4.75rem+env(safe-area-inset-bottom)))] lg:pb-4 border-white/[0.08] bg-[#0A0A0C]/95 backdrop-blur-md'
        }`}
      >
        {sendError && (
          <div
            className={`mb-2 px-3 py-2 rounded-xl border text-xs text-white flex items-center justify-between gap-2 ${
              isGroup ? 'bg-white/10 border-white/25' : 'bg-[#FF3333]/15 border-[#FF3333]/50'
            }`}
          >
            <span className="min-w-0 flex-1">{sendError}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {(attachment || draft.trim() || recordedVoice) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    void handleSubmit(e as unknown as React.FormEvent);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-semibold text-white cursor-pointer"
                >
                  Retry
                </button>
              )}
              <button
                type="button"
                onClick={() => setSendError(null)}
                aria-label="Dismiss error"
                className="cursor-pointer p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {replyTo && (
          <div className="mb-2 px-3 py-2 rounded-xl bg-[#181818] border border-white/25 flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <span className="text-white font-semibold">
                Replying to {replyTo.sender?.display_name || 'Player'}:{' '}
              </span>
              <span className="text-[#B3B3B3] truncate">
                {replyTo.content || replyTo.attachment_name || 'Media'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              aria-label="Cancel reply"
              className="text-[#B3B3B3] hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Multi-File Upload Queue Panel (Premium Rounded Black Cards) */}
        {uploadSnapshot.items.length > 0 && (
          <div
            className="mb-2.5 p-3 rounded-[22px] bg-[#050505] border border-white/18 shadow-2xl space-y-2.5"
            aria-label="Selected attachments preview"
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-white">
                Attachments ({uploadSnapshot.items.length}) ·{' '}
                <span className="font-mono-tabular text-[#A1A1AA]">
                  {uploadSnapshot.totalProgress}%
                </span>
              </span>
              <button
                type="button"
                disabled={sending}
                onClick={() => uploadManagerRef.current?.clearAll()}
                className="text-[11px] font-medium text-[#A1A1AA] hover:text-white cursor-pointer disabled:opacity-40"
              >
                Clear all
              </button>
            </div>
            {uploadSnapshot.isUploading && (
              <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-white transition-all duration-150"
                  style={{ width: `${Math.max(4, uploadSnapshot.totalProgress)}%` }}
                />
              </div>
            )}
            <div className="flex gap-2.5 overflow-x-auto pb-1 scrollbar-thin">
              {uploadSnapshot.items.map((item) => {
                const isImg = item.mediaType === 'image' || item.mimeType.startsWith('image/');
                const isVid = item.mediaType === 'video' || item.mimeType.startsWith('video/');
                const typeBadge = isImg ? 'Image' : isVid ? 'Video' : 'Document';
                return (
                  <div
                    key={item.id}
                    className="relative w-36 shrink-0 rounded-2xl bg-[#111114] border border-white/15 p-2 flex flex-col gap-1.5 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (item.status === 'uploading') {
                          uploadManagerRef.current?.cancelItem(item.id);
                        } else {
                          uploadManagerRef.current?.removeItem(item.id);
                        }
                      }}
                      aria-label={`Remove ${item.fileName}`}
                      className="absolute top-1.5 right-1.5 z-10 w-6 h-6 rounded-full bg-black/85 border border-white/25 hover:bg-white hover:text-black text-white flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>

                    {/* Preview Thumbnail Area */}
                    <div className="w-full h-20 rounded-xl bg-[#0A0A0D] border border-white/10 overflow-hidden flex items-center justify-center relative">
                      {isImg ? (
                        <ImageIcon className="w-6 h-6 text-white/85" />
                      ) : isVid ? (
                        <Video className="w-6 h-6 text-white/85" />
                      ) : (
                        <FileText className="w-6 h-6 text-white/85" />
                      )}
                      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded-md bg-black/80 text-[9px] font-semibold text-white uppercase tracking-wide">
                        {typeBadge}
                      </span>
                      {item.status === 'uploading' && (
                        <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                          <Loader2 className="w-4 h-4 text-white animate-spin" />
                        </div>
                      )}
                    </div>

                    {/* Metadata */}
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-[11px] font-semibold text-white truncate">{item.fileName}</p>
                      <div className="flex items-center justify-between gap-1 text-[10px] font-mono-tabular text-[#A1A1AA]">
                        <span>{formatBytes(item.fileSize)}</span>
                        <span className={item.status === 'failed' ? 'text-white font-semibold' : ''}>
                          {item.status === 'uploading'
                            ? `${item.progress}%`
                            : item.status === 'completed'
                            ? 'Done'
                            : item.status === 'failed'
                            ? 'Failed'
                            : item.status === 'cancelled'
                            ? 'Cancelled'
                            : 'Ready'}
                        </span>
                      </div>
                    </div>

                    {item.status === 'uploading' && (
                      <div className="w-full h-1 rounded-full bg-white/12 overflow-hidden">
                        <div
                          className="h-full bg-white transition-all duration-150"
                          style={{ width: `${Math.max(5, item.progress)}%` }}
                        />
                      </div>
                    )}

                    {item.status === 'failed' && (
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[9px] text-[#D4D4D8] truncate flex-1">
                          {item.error || 'Upload error'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            uploadManagerRef.current?.retryItem(item.id, async (retryIt, onProgress) => {
                              await onSendMessage({
                                content: '',
                                messageType: 'text',
                                replyToId: replyTo?.id ?? null,
                                attachmentFile: retryIt.file,
                                onUploadProgress: onProgress,
                                channelId: activeChannel?.id ?? null,
                              });
                            });
                          }}
                          aria-label={`Retry ${item.fileName}`}
                          className="px-1.5 py-0.5 rounded-md bg-white text-black text-[9px] font-bold inline-flex items-center gap-0.5 cursor-pointer shrink-0"
                        >
                          <RotateCcw className="w-2.5 h-2.5" />
                          <span>Retry</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Single Attachment Preview (Legacy Fallback) */}
        {attachment && (
          <div className="mb-2.5 p-2.5 rounded-2xl bg-[#121216] border border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {attachmentPreview && isAttachmentImage ? (
                  <img
                    src={attachmentPreview}
                    alt={attachment.name}
                    className="w-14 h-14 rounded-xl object-cover border border-white/10 shrink-0"
                  />
                ) : attachmentPreview && isAttachmentVideo ? (
                  <video
                    src={attachmentPreview}
                    controls
                    muted
                    playsInline
                    preload="metadata"
                    className="w-24 h-14 rounded-xl object-cover bg-black border border-white/10 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4 text-sky-400" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-medium text-white truncate">{attachment.name}</p>
                  <p className="text-[11px] text-[#B3B3B3] font-mono-tabular">
                    {isAttachmentVideo ? 'Video · ' : isAttachmentImage ? 'Photo · ' : 'File · '}
                    {formatBytes(attachment.size)} · Limit {shardsState?.uploadLimitLabel || '100 MB'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={sending}
                onClick={() => {
                  setAttachment(null);
                  setUploadProgress(null);
                }}
                aria-label="Remove attachment"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[#B3B3B3] hover:text-white hover:bg-[#1C1C22] cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {uploadProgress !== null && (
              <div className="space-y-1">
                <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-sky-400 transition-all duration-200"
                    style={{ width: `${Math.min(100, Math.max(5, uploadProgress))}%` }}
                  />
                </div>
                <p className="text-[10px] font-mono-tabular text-sky-300">
                  Uploading... {uploadProgress}%
                </p>
              </div>
            )}
          </div>
        )}

        {recordedVoice && (
          <div className="mb-2.5 flex items-center gap-2">
            <VoiceMessageBubble
              variant="preview"
              messageId={`preview-${recordedVoice.file.name}`}
              src={recordedVoice.previewUrl}
              durationSeconds={recordedVoice.durationSeconds}
              waveformPeaks={recordedVoice.peaks}
              reducedMotion={reducedMotion}
            />
            <button
              type="button"
              onClick={discardRecordedVoice}
              aria-label="Discard voice recording"
              title="Discard voice note"
              className={`min-h-[44px] min-w-[44px] rounded-2xl border flex items-center justify-center cursor-pointer press-scale shrink-0 ${
                isGroup
                  ? 'bg-[#141418] border-white/20 hover:border-white text-white'
                  : 'bg-[#1A1214] border-[#DC2626]/35 hover:border-[#DC2626] text-[#FF3333]'
              }`}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Unified + Attachment Menu for BOTH DMs & Groups */}
        <AnimatePresence>
          {attachmentMenuOpen && (
            <motion.div
              key="unified-attachment-menu"
              role="dialog"
              aria-label="Attachment menu"
              initial={reducedMotion ? false : { opacity: 0, y: 10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: reducedMotion ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="mb-2.5 rounded-2xl bg-[#111114]/95 backdrop-blur-xl border border-white/12 shadow-2xl p-2.5 space-y-2"
            >
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  {
                    label: 'Photos',
                    Icon: ImageIcon,
                    enabled: canAttachFiles,
                    onClick: () => {
                      setAttachmentMenuOpen(false);
                      imageInputRef.current?.click();
                    },
                  },
                  {
                    label: 'Videos',
                    Icon: Video,
                    enabled: canAttachFiles,
                    onClick: () => {
                      setAttachmentMenuOpen(false);
                      videoInputRef.current?.click();
                    },
                  },
                  {
                    label: 'Files',
                    Icon: Paperclip,
                    enabled: canAttachFiles,
                    onClick: () => {
                      setAttachmentMenuOpen(false);
                      fileInputRef.current?.click();
                    },
                  },
                  {
                    label: 'Documents',
                    Icon: FileText,
                    enabled: canAttachFiles,
                    onClick: () => {
                      setAttachmentMenuOpen(false);
                      docInputRef.current?.click();
                    },
                  },
                  {
                    label: 'GIFs',
                    Icon: Film,
                    enabled: canSendGifs,
                    onClick: () => {
                      setAttachmentMenuOpen(false);
                      setMediaPickerTab('gif');
                      setEmojiOpen(true);
                    },
                  },
                  {
                    label: 'Stickers',
                    Icon: Sticker,
                    enabled: canUseStickers,
                    onClick: () => {
                      setAttachmentMenuOpen(false);
                      setMediaPickerTab('sticker');
                      setEmojiOpen(true);
                    },
                  },
                  {
                    label: 'Create Poll',
                    Icon: BarChart2,
                    enabled: canCreatePolls,
                    onClick: () => {
                      setAttachmentMenuOpen(false);
                      setCreatePollOpen(true);
                    },
                  },
                ].map(({ label, Icon, enabled, onClick }) => (
                  <button
                    key={label}
                    type="button"
                    disabled={!enabled}
                    onClick={onClick}
                    className={`min-h-[60px] px-2 rounded-xl border text-[11px] font-semibold text-white flex flex-col items-center justify-center gap-1.5 transition-colors ${
                      !enabled
                        ? 'opacity-35 cursor-not-allowed bg-white/[0.02] border-white/5'
                        : isGroup
                        ? 'cursor-pointer press-scale bg-white/[0.04] hover:bg-white/12 border-white/12 hover:border-white/35'
                        : 'cursor-pointer press-scale bg-white/[0.03] hover:bg-sky-500/15 border-white/[0.07] hover:border-sky-400/40'
                    }`}
                  >
                    <Icon className="w-4 h-4 text-white" strokeWidth={2} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
              <div className="px-1 flex items-center justify-between text-[10px] text-[#9EA6B8]">
                <span>Max upload: {shardsState?.uploadLimitLabel || '100 MB'}</span>
                {onOpenShards && (!shardsState || shardsState.effectiveTier === 'free') && (
                  <button
                    type="button"
                    onClick={() => {
                      setAttachmentMenuOpen(false);
                      onOpenShards();
                    }}
                    className="text-sky-400 font-semibold hover:text-sky-300 cursor-pointer"
                  >
                    Upgrade to 2 GB
                  </button>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <ChatMediaPicker
          open={emojiOpen}
          initialTab={mediaPickerTab}
          userId={currentUser.id}
          canUploadCustom={Boolean(shardsState?.entitlements?.customMediaUploads)}
          groupId={isGroup ? conversation.id : null}
          groupName={isGroup ? conversation.name || 'Server' : null}
          isDm={!isGroup}
          shardsTier={shardsState?.effectiveTier ?? 'free'}
          onClose={() => setEmojiOpen(false)}
          onOpenShards={onOpenShards}
          onInsertEmoji={(em) => setDraft((prev) => `${prev}${em}`)}
          onSendMedia={async ({ kind, url, title }) => {
            await onSendMessage({
              content: '',
              messageType: kind,
              mediaUrl: url,
              mediaTitle: title,
              replyToId: replyTo?.id ?? null,
              channelId: activeChannel?.id ?? null,
            });
            setReplyTo(null);
          }}
        />

        {commandNotice && (
          <div className="mb-2 rounded-xl border border-white/20 bg-[#111111] px-3.5 py-2 text-xs text-white flex items-start justify-between gap-2">
            <span className="whitespace-pre-wrap leading-relaxed">{commandNotice}</span>
            <button
              type="button"
              onClick={() => setCommandNotice(null)}
              aria-label="Dismiss command output"
              className="text-neutral-400 hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {isGroup && mentionAutocompleteItems.length > 0 && (
          <div
            role="listbox"
            aria-label="Mention suggestions"
            className="mb-2 rounded-2xl border border-white/15 bg-[#0C0C0E] p-1.5 max-h-52 overflow-y-auto space-y-0.5"
          >
            {mentionAutocompleteItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setDraft((prev) =>
                    prev.replace(/(^|\s)@([^\s@]{0,32})$/, `$1${item.insertText}`)
                  );
                }}
                className="w-full px-3 py-2 rounded-xl hover:bg-white/10 text-start flex items-center justify-between gap-3 cursor-pointer"
              >
                <span
                  className="text-xs font-semibold truncate"
                  style={item.color ? { color: item.color } : undefined}
                >
                  {item.label}
                </span>
                <span className="text-[11px] text-neutral-400 truncate shrink-0">
                  {item.subtitle}
                </span>
              </button>
            ))}
          </div>
        )}

        {isGroup && draft.startsWith('/') && onExecuteCommand && (
          <div className="mb-2 rounded-2xl border border-white/15 bg-[#0C0C0E] p-1.5 max-h-48 overflow-y-auto space-y-0.5">
            {SLASH_COMMANDS.filter((sc) =>
              sc.cmd.toLowerCase().startsWith(draft.trim().toLowerCase().split(' ')[0] || '/')
            ).map((sc) => (
              <button
                key={sc.cmd}
                type="button"
                onClick={() => setDraft(sc.cmd)}
                className="w-full px-3 py-2 rounded-xl hover:bg-white/10 text-left flex items-center justify-between gap-3 cursor-pointer"
              >
                <span className="text-xs font-mono font-semibold text-white truncate">{sc.cmd}</span>
                <span className="text-[11px] text-neutral-400 truncate shrink-0">{sc.desc}</span>
              </button>
            ))}
          </div>
        )}

        {isMutedMember ? (
          <div
            className={`min-h-[44px] px-4 rounded-xl border flex items-center justify-center gap-2 text-xs ${
              isGroup
                ? 'bg-white/10 border-white/25 text-white'
                : 'bg-[#FF3333]/10 border-[#FF3333]/40 text-[#FF3333]'
            }`}
          >
            <Shield className="w-4 h-4 shrink-0" />
            <span>
              You are muted until {new Date(myMember!.muted_until!).toLocaleString()}
              {myMember?.muted_reason ? ` · ${myMember.muted_reason}` : ''}
            </span>
          </div>
        ) : blockedByArchivedChannel && activeChannel ? (
          <div className="min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#151518] border border-[#303030] flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-300">
            <div className="flex items-center gap-2 min-w-0">
              <Archive className="w-4 h-4 text-neutral-400 shrink-0" />
              <span>This channel is archived and read-only.</span>
            </div>
            {showSettingsButton && (
              <button
                type="button"
                onClick={() => {
                  void archiveGroupChannel(conversation.id, activeChannel.id, false)
                    .then(() => onRefreshChannels?.())
                    .catch((err) =>
                      setSendError(extractApiErrorMessage(err, 'Unable to unarchive channel.'))
                    );
                }}
                className="px-3 py-1.5 rounded-xl bg-white text-black text-xs font-bold cursor-pointer"
              >
                Unarchive
              </button>
            )}
          </div>
        ) : !canSendInChannel ? (
          <div className="min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#151515] border border-[#303030] flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-300">
            <div className="flex items-center gap-2 min-w-0">
              <Lock className="w-4 h-4 text-neutral-400 shrink-0" />
              <span>You don&apos;t have permission to send messages in this channel.</span>
            </div>
            {showSettingsButton || canManageRolesInGroup ? (
              <button
                type="button"
                onClick={() => onOpenGroupSettings('roles')}
                className="text-xs font-semibold text-white underline underline-offset-2 hover:text-neutral-200 cursor-pointer whitespace-nowrap"
              >
                Group Settings → Roles.
              </button>
            ) : (
              <span className="text-[11px] font-medium text-neutral-400 whitespace-nowrap">
                Group Settings → Roles.
              </span>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex items-center gap-1.5 sm:gap-2">
            {/* Hidden multi-file inputs */}
            <input
              ref={imageInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,image/gif"
              aria-label="Choose photo attachment"
              className="hidden"
              onChange={(e) => {
                handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={videoInputRef}
              type="file"
              multiple
              accept="video/mp4,video/webm,video/quicktime"
              aria-label="Choose video attachment"
              className="hidden"
              onChange={(e) => {
                handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={docInputRef}
              type="file"
              multiple
              accept=".pdf,.txt,.csv,.md,.json,.doc,.docx,.xls,.xlsx,.pptx"
              aria-label="Choose document attachment"
              className="hidden"
              onChange={(e) => {
                handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,audio/*,.pdf,.txt,.csv,.md,.json,.zip,.doc,.docx,.xls,.xlsx,.pptx"
              aria-label="Choose any file attachment"
              className="hidden"
              onChange={(e) => {
                handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />

            {recording ? (
              <div
                className={`flex-1 min-h-[44px] px-3 py-1.5 rounded-full border flex items-center gap-2.5 ${
                  isGroup ? 'bg-[#151515] border-white/35' : 'bg-[#150E10] border-[#DC2626]/65'
                }`}
              >
                <button
                  type="button"
                  onClick={() => void cancelVoiceRecording()}
                  aria-label="Cancel voice recording"
                  className="min-h-[36px] min-w-[36px] rounded-full bg-black/60 border border-white/15 text-[#A1A1AA] hover:text-white flex items-center justify-center cursor-pointer press-scale shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`w-2 h-2 rounded-full animate-pulse ${
                      isGroup ? 'bg-white' : 'bg-[#DC2626]'
                    }`}
                  />
                  <span className="text-xs font-mono-tabular font-semibold text-white">
                    {formatDuration(recordSeconds)}
                  </span>
                </div>

                <div className="flex-1 h-6 flex items-center gap-[3px] px-1 overflow-hidden">
                  {recordingBars.map((level, idx) => (
                    <span
                      key={idx}
                      style={{ height: `${Math.round(Math.max(18, level * 100))}%` }}
                      className={`flex-1 rounded-full transition-[height] duration-75 ${
                        isGroup ? 'bg-white' : 'bg-[#DC2626]'
                      }`}
                    />
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => void stopVoiceRecording()}
                  aria-label="Stop and preview voice message"
                  className="min-h-[36px] px-3 rounded-full bg-white text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer press-scale shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Done</span>
                </button>
              </div>
            ) : (
              <>
                {/* Main rounded composer pill: + | input | mic | send */}
                <div
                  className={`flex-1 min-w-0 flex items-center gap-1.5 p-1 rounded-full border transition-colors ${
                    isGroup
                      ? 'bg-[#151515] border-[#303030] focus-within:border-white/40'
                      : 'bg-[#101014] border-white/[0.12] focus-within:border-white/30'
                  }`}
                >
                  <button
                    type="button"
                    disabled={!canOpenAttachmentMenu}
                    onClick={() => {
                      if (!canOpenAttachmentMenu) return;
                      setCallMenuOpen(false);
                      setEmojiOpen(false);
                      setAttachmentMenuOpen((v) => !v);
                    }}
                    aria-label="Open attachment menu"
                    aria-expanded={attachmentMenuOpen}
                    title={canOpenAttachmentMenu ? 'Attach media or files' : 'Missing Attach Files permission'}
                    className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full shrink-0 transition-colors ${
                      !canOpenAttachmentMenu
                        ? 'opacity-35 cursor-not-allowed bg-[#191920] text-neutral-500'
                        : attachmentMenuOpen
                        ? isGroup
                          ? 'bg-white text-black cursor-pointer press-scale'
                          : 'bg-sky-500 text-[#031321] cursor-pointer press-scale'
                        : 'bg-[#191920] text-white hover:bg-[#23232C] cursor-pointer press-scale'
                    }`}
                  >
                    <Plus className="w-5 h-5" />
                  </button>

                  {isNativeAndroid() && (
                    <button
                      type="button"
                      onClick={() => void handleNativeCamera()}
                      aria-label="Camera or gallery"
                      className="min-h-[40px] min-w-[36px] flex items-center justify-center rounded-full text-[#A1A1AA] hover:text-white cursor-pointer press-scale shrink-0"
                    >
                      <Camera className="w-4 h-4" />
                    </button>
                  )}

                  {isGroup && canPostAnnouncements && (
                    <button
                      type="button"
                      title="Toggle Announcement Message"
                      onClick={() => setIsAnnouncement((v) => !v)}
                      className={`min-h-[38px] min-w-[36px] flex items-center justify-center rounded-full cursor-pointer press-scale shrink-0 ${
                        isAnnouncement
                          ? 'bg-white text-black'
                          : 'text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      <Megaphone className="w-4 h-4" />
                    </button>
                  )}

                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      onTypingSignal();
                    }}
                    placeholder={
                      recordedVoice
                        ? 'Add a caption...'
                        : isAnnouncement
                        ? `Announcement in ${activeChannel ? `#${activeChannel.name}` : title}...`
                        : isPrivateDm
                        ? 'Your message...'
                        : `Message ${activeChannel ? `#${activeChannel.name}` : title}...`
                    }
                    className="flex-1 min-w-0 min-h-[40px] px-2 bg-transparent text-sm text-white placeholder:text-[#71717A] focus:outline-none"
                  />

                  <button
                    type="button"
                    disabled={!canRecordVoice}
                    onClick={() => void startVoiceRecording()}
                    aria-label="Record voice message"
                    title={canRecordVoice ? 'Record voice message' : 'Missing Attach Files permission'}
                    className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full shrink-0 transition-colors ${
                      !canRecordVoice
                        ? 'opacity-35 cursor-not-allowed text-neutral-500'
                        : 'text-[#B3B3B3] hover:text-white hover:bg-white/[0.08] cursor-pointer press-scale'
                    }`}
                  >
                    <Mic className="w-4 h-4" />
                  </button>

                  <button
                    type="submit"
                    disabled={
                      sending ||
                      recording ||
                      (!draft.trim() &&
                        !attachment &&
                        !uploadSnapshot.items.some((i) => i.status === 'queued' || i.status === 'failed') &&
                        !recordedVoice)
                    }
                    aria-label="Send message"
                    className={`min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center disabled:opacity-40 cursor-pointer shrink-0 press-scale transition-colors ${
                      isGroup
                        ? 'bg-white hover:bg-neutral-200 text-black'
                        : 'bg-[#DC2626] hover:bg-[#EF4444] text-white'
                    }`}
                  >
                    {sending ? (
                      <LoadingSpinner size="xs" />
                    ) : (
                      <ArrowRight className="w-4 h-4" />
                    )}
                  </button>
                </div>

                {/* Separate Rounded Emoji / GIF / Sticker Launcher Button */}
                <button
                  type="button"
                  disabled={!canUseMediaPicker}
                  onClick={() => {
                    if (!canUseMediaPicker) return;
                    setAttachmentMenuOpen(false);
                    setEmojiOpen((v) => !v);
                  }}
                  aria-label="Open Emoji, GIF, and Sticker picker"
                  title={canUseMediaPicker ? 'Emoji, GIF & Stickers' : 'Missing emoji & media permission'}
                  className={`min-h-[48px] min-w-[48px] rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                    !canUseMediaPicker
                      ? 'opacity-35 cursor-not-allowed bg-[#151515] border-[#303030] text-neutral-500'
                      : emojiOpen
                      ? isGroup
                        ? 'bg-white border-white text-black cursor-pointer press-scale'
                        : 'bg-sky-500 border-sky-400 text-[#031321] cursor-pointer press-scale'
                      : isGroup
                      ? 'bg-[#151515] border-[#303030] text-white hover:bg-[#1E1E1E] hover:border-white/40 cursor-pointer press-scale'
                      : 'bg-[#101014] border-white/[0.12] text-white hover:border-sky-400/50 cursor-pointer press-scale'
                  }`}
                >
                  <Smile className="w-5 h-5" />
                </button>
              </>
            )}
          </form>
        )}
      </footer>
      </div>

      {/* Contextual Three-Dot Category / Channel Action Sheet (Pure B&W) */}
      <AnimatePresence>
        {contextMenuTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.14 }}
            className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setContextMenuTarget(null)}
            role="dialog"
            aria-modal="true"
            aria-label={
              contextMenuTarget.type === 'category'
                ? `${contextMenuTarget.cat.name} options`
                : `${contextMenuTarget.ch.name} options`
            }
          >
            <motion.div
              initial={reducedMotion ? false : { y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={reducedMotion ? undefined : { y: 30, opacity: 0 }}
              transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm bg-[#111113] border border-[#2C2C30] rounded-t-[28px] sm:rounded-[28px] overflow-hidden text-white shadow-2xl"
            >
              <div className="sm:hidden flex justify-center pt-2.5 pb-1">
                <div className="w-10 h-1 rounded-full bg-white/25" />
              </div>
              <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                    {contextMenuTarget.type === 'category' ? 'Category Actions' : 'Channel Actions'}
                  </p>
                  <p className="text-sm font-bold text-white truncate">
                    {contextMenuTarget.type === 'category'
                      ? contextMenuTarget.cat.name
                      : `${contextMenuTarget.ch.channel_type === 'voice' ? '' : '#'}${contextMenuTarget.ch.name}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setContextMenuTarget(null)}
                  aria-label="Close options menu"
                  className="w-8 h-8 rounded-full bg-[#151519] border border-white/12 flex items-center justify-center text-neutral-300 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-2.5 space-y-1">
                {contextMenuTarget.type === 'category' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const cat = contextMenuTarget.cat;
                        setContextMenuTarget(null);
                        onManageCategoryPermissions?.(cat);
                      }}
                      className="w-full min-h-[42px] px-3 rounded-[14px] hover:bg-[#151519] flex items-center gap-3 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Shield className="w-4 h-4 text-neutral-300" />
                      Edit Category & Permissions
                    </button>
                    {onSyncCategoryPermissions && (
                      <button
                        type="button"
                        onClick={() => {
                          const cat = contextMenuTarget.cat;
                          setContextMenuTarget(null);
                          void onSyncCategoryPermissions(cat);
                        }}
                        className="w-full min-h-[42px] px-3 rounded-[14px] hover:bg-[#151519] flex items-center gap-3 text-xs font-semibold text-white cursor-pointer"
                      >
                        <RefreshCw className="w-4 h-4 text-neutral-300" />
                        Sync Permissions with Channels
                      </button>
                    )}
                    {onMoveCategory && (
                      <div className="grid grid-cols-2 gap-1.5 px-1 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            const cat = contextMenuTarget.cat;
                            setContextMenuTarget(null);
                            void onMoveCategory(cat.id, 'up');
                          }}
                          className="min-h-[38px] px-3 rounded-[12px] bg-[#151519] border border-white/10 flex items-center justify-center gap-1.5 text-xs font-semibold text-neutral-200 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                          Move Up
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const cat = contextMenuTarget.cat;
                            setContextMenuTarget(null);
                            void onMoveCategory(cat.id, 'down');
                          }}
                          className="min-h-[38px] px-3 rounded-[12px] bg-[#151519] border border-white/10 flex items-center justify-center gap-1.5 text-xs font-semibold text-neutral-200 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                          Move Down
                        </button>
                      </div>
                    )}
                    {onDeleteCategory && (
                      <button
                        type="button"
                        onClick={() => {
                          const cat = contextMenuTarget.cat;
                          setContextMenuTarget(null);
                          void onDeleteCategory(cat);
                        }}
                        className="w-full min-h-[42px] px-3 rounded-[14px] hover:bg-white/10 flex items-center gap-3 text-xs font-semibold text-neutral-300 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                        Delete Category
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const ch = contextMenuTarget.ch;
                        setContextMenuTarget(null);
                        onManageChannelPermissions?.(ch);
                      }}
                      className="w-full min-h-[42px] px-3 rounded-[14px] hover:bg-[#151519] flex items-center gap-3 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Shield className="w-4 h-4 text-neutral-300" />
                      Edit Channel & Permissions
                    </button>
                    {onDuplicateChannel && (
                      <button
                        type="button"
                        onClick={() => {
                          const ch = contextMenuTarget.ch;
                          setContextMenuTarget(null);
                          void onDuplicateChannel(ch);
                        }}
                        className="w-full min-h-[42px] px-3 rounded-[14px] hover:bg-[#151519] flex items-center gap-3 text-xs font-semibold text-white cursor-pointer"
                      >
                        <Copy className="w-4 h-4 text-neutral-300" />
                        Duplicate Channel
                      </button>
                    )}
                    {onMoveChannel && (
                      <div className="grid grid-cols-2 gap-1.5 px-1 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            const ch = contextMenuTarget.ch;
                            setContextMenuTarget(null);
                            void onMoveChannel(ch.id, 'up');
                          }}
                          className="min-h-[38px] px-3 rounded-[12px] bg-[#151519] border border-white/10 flex items-center justify-center gap-1.5 text-xs font-semibold text-neutral-200 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                          Move Up
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const ch = contextMenuTarget.ch;
                            setContextMenuTarget(null);
                            void onMoveChannel(ch.id, 'down');
                          }}
                          className="min-h-[38px] px-3 rounded-[12px] bg-[#151519] border border-white/10 flex items-center justify-center gap-1.5 text-xs font-semibold text-neutral-200 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                          Move Down
                        </button>
                      </div>
                    )}
                    {onDeleteChannel && contextMenuTarget.ch.slug !== 'general' && (
                      <button
                        type="button"
                        onClick={() => {
                          const ch = contextMenuTarget.ch;
                          setContextMenuTarget(null);
                          void onDeleteChannel(ch);
                        }}
                        className="w-full min-h-[42px] px-3 rounded-[14px] hover:bg-white/10 flex items-center gap-3 text-xs font-semibold text-neutral-300 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                        Delete Channel
                      </button>
                    )}
                  </>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {isPrivateDm && (
        <ChatStreakModal
          open={streakModalOpen}
          peerName={title || 'Friend'}
          streak={chatStreak}
          reducedMotion={reducedMotion}
          onClose={() => setStreakModalOpen(false)}
        />
      )}

      {isGroup && activeChannel && (
        <ChannelDetailsPage
          open={channelDetailsOpen}
          onClose={() => setChannelDetailsOpen(false)}
          groupId={conversation.id}
          channel={activeChannel}
          categories={categories}
          currentUser={currentUser}
          reducedMotion={reducedMotion}
          onJumpToMessage={(messageId) => {
            setChannelDetailsOpen(false);
            scrollToMessage(messageId);
          }}
          onPreviewMedia={onPreviewMedia}
          onOpenFullscreenVideo={onOpenFullscreenVideo}
          onTogglePinMessage={onTogglePinMessage}
          onManageChannelPermissions={onManageChannelPermissions}
          onRefreshChannels={onRefreshChannels}
          onStartDm={onStartDm}
          onOpenConversation={onOpenConversation}
          onSendFriendRequest={onSendFriendRequest}
          onBackInterceptChange={setChannelDetailsHasSubModal}
        />
      )}

      {isGroup && selectedMemberUserId && (
        <MemberProfilePanel
          open={Boolean(selectedMemberUserId)}
          onClose={() => setSelectedMemberUserId(null)}
          groupId={conversation.id}
          userId={selectedMemberUserId}
          currentUser={currentUser}
          reducedMotion={reducedMotion}
          onStartDm={onStartDm}
          onOpenConversation={onOpenConversation}
          onSendFriendRequest={onSendFriendRequest}
          onMemberUpdated={onRefreshChannels}
        />
      )}

      {isGroup && (groupReportTarget || reportingMsg) && (
        <Suspense fallback={null}>
          <ReportModal
            open={Boolean(groupReportTarget || reportingMsg)}
            onClose={() => {
              setGroupReportTarget(null);
              setReportingMsg(null);
            }}
            groupId={conversation.id}
            currentUserId={currentUser.id}
            targetType={reportingMsg ? 'message' : groupReportTarget?.targetType || 'channel'}
            targetLabel={
              reportingMsg
                ? `Message from ${reportingMsg.sender?.display_name || 'Member'}`
                : groupReportTarget?.targetLabel
            }
            targetUserId={reportingMsg ? reportingMsg.sender_id : groupReportTarget?.targetUserId}
            targetMessageId={reportingMsg ? reportingMsg.id : groupReportTarget?.targetMessageId}
            targetChannelId={
              reportingMsg
                ? activeChannel?.id ?? null
                : groupReportTarget?.targetChannelId
            }
            reducedMotion={reducedMotion}
          />
        </Suspense>
      )}
      {createPollOpen && (
        <Suspense fallback={null}>
          <CreatePollModal
            isOpen={createPollOpen}
            conversationId={conversation.id}
            channelId={isGroup ? activeChannel?.id ?? null : null}
            contextLabel={
              isGroup
                ? activeChannel?.name
                  ? `#${activeChannel.name}`
                  : conversation.name || 'Server'
                : initialPeer?.display_name || conversation.name || 'Direct Message'
            }
            isGroup={isGroup}
            onClose={() => setCreatePollOpen(false)}
            onCreated={() => {
              setCreatePollOpen(false);
            }}
          />
        </Suspense>
      )}
    </div>
  );
};
