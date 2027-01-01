import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BadgeCheck,
  Bell,
  Coins,
  Gamepad2,
  Link2,
  MessageSquare,
  Plus,
  Search,
  Settings,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { formatCoins } from '../data/shopCatalog';
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';
import { StreakFlameBadge } from './ChatStreakModal';
import { ChatThread } from './ChatThread';
import type { VideoFullscreenLaunchPayload } from './ChatVideoMessage';
import { AsyncStateView } from './LoadingSpinner';
import { ProfileTagBadge } from './ProfileTagBadge';
import { OfficialBoardBanner } from './OfficialBoardBanner';
import type { OfficialBoardConfig } from '../lib/officialBoard';
import { ServerTagBadge } from './ServerTagBadge';
import { StaffTeamBadge } from './RoleBadge';
import { dedupeById, dedupeByKey } from '../lib/dedupe';
import { useI18n } from '../lib/i18n';
import { isSafeMediaUrl } from '../lib/validation';
import type { ChannelPermissionOverrideRecord } from '../lib/channelPermissions';
import type {
  ChatStreakState,
  CommunityAnnouncement,
  Conversation,
  Friendship,
  GamingEvent,
  GroupCategory,
  GroupChannel,
  GroupRoleDef,
  Message,
  Profile,
  ShardsStatePayload,
  TeamRecruitment,
  VoiceParticipant,
} from '../types/flick';

type HomeListTab = 'friends' | 'chats' | 'groups';

interface HomeWorkspaceProps {
  currentUser: Profile;
  friendships: Friendship[];
  conversations: Conversation[];
  publicGroups: Conversation[];
  recommendedPlayers: Profile[];
  gamingEvents: GamingEvent[];
  teamRecruitments: TeamRecruitment[];
  communityAnnouncements: CommunityAnnouncement[];
  unreadNotifications: number;
  activeConversationId: string | null;
  activeChannelByConv?: Record<string, string | null>;
  messagesByConv: Record<string, Message[]>;
  loadingMessages: boolean;
  hasMoreByConv: Record<string, boolean>;
  typingUsersByConv: Record<string, string[]>;
  voiceByConv: Record<string, VoiceParticipant[]>;
  activeVoiceConvId: string | null;
  isMuted: boolean;
  isDeafened: boolean;
  isSpeaking: boolean;
  reducedMotion: boolean;
  redGlowBorders: boolean;
  shardsState?: ShardsStatePayload | null;
  streaksByConv?: Record<string, ChatStreakState>;
  coinSyncing?: boolean;
  coinConfirmed?: boolean;
  onOpenShards?: () => void;
  onOpenCoinCenter?: () => void;
  onSelectConversation: (convId: string | null) => void;
  onSelectChannel?: (convId: string, channelId: string) => void;
  onJumpToNotifications: () => void;
  onJumpToProfile: () => void;
  onOpenAddFriend: () => void;
  onOpenCreateGroup: () => void;
  onOpenJoinGroup: () => void;
  onOpenDiscoverCreate: (kind: 'event' | 'recruitment' | 'announcement') => void;
  onOpenFriendProfile: (profile: Profile) => void;
  onStartDm: (userId: string) => Promise<void>;
  onSendFriendRequest: (userId: string) => Promise<void>;
  onRespondFriendRequest: (friendshipId: string, action: 'accepted' | 'declined') => Promise<void>;
  onLoadOlderMessages: (convId: string) => Promise<void>;
  onSendMessage: (
    convId: string,
    params: {
      content: string;
      messageType?: 'text' | 'announcement' | 'gif' | 'sticker';
      mediaUrl?: string | null;
      mediaTitle?: string | null;
      replyToId?: string | null;
      attachmentFile?: File | null;
      onUploadProgress?: (percent: number) => void;
      voiceBlob?: { file: File; durationSeconds: number; waveformPeaks?: number[] } | null;
      channelId?: string | null;
    }
  ) => Promise<void>;
  onRetryMessage?: (convId: string, message: Message) => Promise<void>;
  onEditMessage: (convId: string, messageId: string, newContent: string) => Promise<void>;
  onDeleteMessage: (convId: string, messageId: string) => Promise<void>;
  onToggleReaction: (convId: string, messageId: string, emoji: string) => Promise<void>;
  onTogglePinMessage?: (convId: string, messageId: string) => Promise<void>;
  onForwardMessage?: (message: Message) => void;
  onReportMessage?: (convId: string, message: Message, reason: string) => Promise<void>;
  onTypingSignal: (convId: string) => void;
  onOpenGroupSettings: (
    group: Conversation,
    initialSection?: 'menu' | 'overview' | 'channels' | 'roles' | 'members' | 'permissions' | 'invites' | 'boost' | 'moderation'
  ) => void;
  categoriesByConv?: Record<string, GroupCategory[]>;
  groupRolesByConv?: Record<string, GroupRoleDef[]>;
  groupOverridesByConv?: Record<string, ChannelPermissionOverrideRecord[]>;
  hideMutedChannelsByConv?: Record<string, boolean>;
  canManageSettingsByConv?: Record<string, boolean>;
  onToggleCategoryCollapsed?: (convId: string, categoryId: string, nextCollapsed: boolean) => void;
  onManageChannelPermissions?: (convId: string, channel: GroupChannel) => void;
  onManageCategoryPermissions?: (convId: string, category: GroupCategory) => void;
  onDuplicateChannel?: (convId: string, channel: GroupChannel) => Promise<void> | void;
  onDeleteChannel?: (convId: string, channel: GroupChannel) => Promise<void> | void;
  onSyncCategoryPermissions?: (convId: string, category: GroupCategory) => Promise<void> | void;
  onDeleteCategory?: (convId: string, category: GroupCategory) => Promise<void> | void;
  onMoveCategory?: (convId: string, categoryId: string, direction: 'up' | 'down') => Promise<void> | void;
  onMoveChannel?: (convId: string, channelId: string, direction: 'up' | 'down') => Promise<void> | void;
  onOpenCommunityOverview?: (group: Conversation) => void;
  onOpenCommunityEvents?: (group: Conversation) => void;
  onBoostCommunity?: (group: Conversation) => Promise<void> | void;
  onCopyInviteLink?: (group: Conversation) => void;
  onCreateChannel?: (group: Conversation) => void;
  onCreateCategory?: (group: Conversation) => void;
  onRefreshChannels?: (groupId: string) => Promise<void> | void;
  onExecuteCommand?: (
    convId: string,
    command: string,
    channelId?: string | null
  ) => Promise<{ message: string; clearedIds?: string[] } | void>;
  activeVoiceChannelId?: string | null;
  isJoiningVoice?: boolean;
  isVoiceScreenSharing?: boolean;
  localVoiceScreenStream?: MediaStream | null;
  remoteVoiceScreenShare?: { userId: string; userName: string; stream: MediaStream } | null;
  voicePeerStates?: Record<string, 'connecting' | 'connected'>;
  voiceError?: string | null;
  onJoinVoice: (convId: string, channelId?: string | null) => Promise<void>;
  onLeaveVoice: () => Promise<void>;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onToggleVoiceScreenShare?: () => Promise<void>;
  onDismissVoiceError?: () => void;
  registerGroupBackHandler?: (fn: (() => boolean) | null) => void;
  workspaceLoading?: boolean;
  workspaceError?: string | null;
  onRetryWorkspace?: () => void;
  onPreviewMedia: (url: string, alt: string) => void;
  onOpenFullscreenVideo?: (payload: VideoFullscreenLaunchPayload) => void;
  onJoinPublicGroup: (
    codeOrId: string
  ) => Promise<void | { pending?: boolean; message?: string }>;
  isVisible?: boolean;
  onMessagesViewed?: (convId: string, messageIds: string[]) => void;
  profileOpeningFireworksEnabled?: boolean;
  officialBoardConfig?: OfficialBoardConfig | null;
}

export const HomeWorkspace: React.FC<HomeWorkspaceProps> = ({
  currentUser,
  friendships,
  conversations,
  publicGroups,
  unreadNotifications,
  activeConversationId,
  activeChannelByConv,
  messagesByConv,
  loadingMessages,
  hasMoreByConv,
  typingUsersByConv,
  voiceByConv,
  activeVoiceConvId,
  isMuted,
  isDeafened,
  isSpeaking,
  reducedMotion,
  shardsState,
  streaksByConv,
  coinSyncing = false,
  profileOpeningFireworksEnabled = true,
  officialBoardConfig = null,
  coinConfirmed = true,
  onOpenShards,
  onOpenCoinCenter,
  onSelectConversation,
  onSelectChannel,
  onJumpToNotifications,
  onJumpToProfile,
  onOpenAddFriend,
  onOpenCreateGroup,
  onOpenJoinGroup,
  onOpenFriendProfile,
  onStartDm,
  onSendFriendRequest,
  onLoadOlderMessages,
  onSendMessage,
  onRetryMessage,
  onEditMessage,
  onDeleteMessage,
  onToggleReaction,
  onTogglePinMessage,
  onForwardMessage,
  onReportMessage,
  onTypingSignal,
  onOpenGroupSettings,
  categoriesByConv,
  groupRolesByConv,
  groupOverridesByConv,
  hideMutedChannelsByConv,
  canManageSettingsByConv,
  onToggleCategoryCollapsed,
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
  workspaceLoading = false,
  workspaceError = null,
  onRetryWorkspace,
  onPreviewMedia,
  onOpenFullscreenVideo,
  onJoinPublicGroup,
  isVisible = true,
  onMessagesViewed,
}) => {
  const { t, pluralize } = useI18n();
  const [activeTab, setActiveTab] = useState<HomeListTab>('friends');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [visibleFriendsCount, setVisibleFriendsCount] = useState(40);
  const [joiningGroupId, setJoiningGroupId] = useState<string | null>(null);
  const [groupFeedback, setGroupFeedback] = useState<string | null>(null);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId]
  );

  const activeChannelId = useMemo(() => {
    if (!activeConversation || activeConversation.type !== 'group') return null;
    const explicit = activeChannelByConv?.[activeConversation.id];
    if (explicit && activeConversation.channels?.some((ch) => ch.id === explicit)) {
      return explicit;
    }
    return (
      activeConversation.channels?.find((ch) => ch.channel_type !== 'voice')?.id ??
      activeConversation.channels?.[0]?.id ??
      null
    );
  }, [activeConversation, activeChannelByConv]);

  const acceptedFriends = useMemo(() => {
    return dedupeByKey(
      friendships
        .filter((f) => f.status === 'accepted' && Boolean(f.peer))
        .map((f) => f.peer as Profile),
      (friend) => friend.id
    );
  }, [friendships]);

  const dmConversations = useMemo(
    () => dedupeById(conversations.filter((c) => c.type === 'dm')),
    [conversations]
  );
  const myGroups = useMemo(
    () => dedupeById(conversations.filter((c) => c.type === 'group')),
    [conversations]
  );

  const q = searchQuery.trim().toLowerCase();

  const filteredFriends = useMemo(() => {
    if (!q) return acceptedFriends;
    return acceptedFriends.filter((p) => {
      const name = (p.display_name || '').toLowerCase();
      const username = (p.username || '').toLowerCase();
      const flickId = (p.flick_id || '').toLowerCase();
      return name.includes(q) || username.includes(q) || flickId.includes(q);
    });
  }, [acceptedFriends, q]);

  const filteredDms = useMemo(() => {
    if (!q) return dmConversations;
    return dmConversations.filter((conv) => {
      const name = (conv.peer?.display_name || conv.name || '').toLowerCase();
      const username = (conv.peer?.username || '').toLowerCase();
      const last = (conv.last_message?.content || '').toLowerCase();
      return name.includes(q) || username.includes(q) || last.includes(q);
    });
  }, [dmConversations, q]);

  const filteredGroups = useMemo(() => {
    if (!q) return myGroups;
    return myGroups.filter((g) => {
      return (
        (g.name || '').toLowerCase().includes(q) ||
        (g.description || '').toLowerCase().includes(q)
      );
    });
  }, [myGroups, q]);

  const filteredPublicGroups = useMemo(() => {
    const unique = dedupeById(publicGroups);
    if (!q) return unique;
    return unique.filter((g) => {
      return (
        (g.name || '').toLowerCase().includes(q) ||
        (g.description || '').toLowerCase().includes(q)
      );
    });
  }, [publicGroups, q]);

  const unreadChatsCount = dmConversations.reduce((acc, c) => acc + (c.unread_count || 0), 0);
  const unreadGroupsCount = myGroups.reduce((acc, c) => acc + (c.unread_count || 0), 0);

  const handleJoinPublic = async (group: Conversation) => {
    setJoiningGroupId(group.id);
    setGroupFeedback(null);
    try {
      const res = await onJoinPublicGroup(group.invite_code || group.id);
      if (res && res.pending) {
        setGroupFeedback(res.message || t('home.joinRequestSent'));
      } else {
        setGroupFeedback(t('home.joinedGroup', { name: group.name || '' }));
      }
    } catch (err) {
      setGroupFeedback(err instanceof Error ? err.message : t('home.joinGroupFailed'));
    } finally {
      setJoiningGroupId(null);
    }
  };

  return (
    <div className="flex flex-col h-full w-full overflow-hidden bg-[#050505] light:bg-[#F5F5F7] text-white light:text-[#0A0A0A] transition-colors duration-200">
      <AnimatePresence initial={false}>
        {activeConversation ? (
          <motion.div
            key={activeConversation.id}
            initial={reducedMotion ? false : { opacity: 0.94, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.14, ease: [0.16, 1, 0.3, 1] }}
            className="h-full w-full"
          >
            <ChatThread
              conversation={activeConversation}
              currentUser={currentUser}
              friendships={friendships}
              messages={messagesByConv[activeConversation.id] ?? []}
              loadingMessages={loadingMessages}
              hasMoreMessages={Boolean(hasMoreByConv[activeConversation.id])}
              typingUsers={typingUsersByConv[activeConversation.id] ?? []}
              voiceParticipants={voiceByConv[activeConversation.id] ?? []}
              inVoiceRoom={activeVoiceConvId === activeConversation.id}
              isMuted={isMuted}
              isDeafened={isDeafened}
              isSpeaking={isSpeaking}
              reducedMotion={reducedMotion}
              shardsState={shardsState}
              onOpenShards={onOpenShards}
              profileOpeningFireworksEnabled={profileOpeningFireworksEnabled}
              channels={activeConversation.channels ?? []}
              categories={
                categoriesByConv?.[activeConversation.id]?.length
                  ? categoriesByConv[activeConversation.id]
                  : activeConversation.categories ?? []
              }
              groupRoles={
                groupRolesByConv?.[activeConversation.id]?.length
                  ? groupRolesByConv[activeConversation.id]
                  : activeConversation.roles ?? []
              }
              permissionOverrides={groupOverridesByConv?.[activeConversation.id] ?? []}
              activeChannelId={activeChannelId}
              hideMutedChannels={Boolean(hideMutedChannelsByConv?.[activeConversation.id])}
              canManageSettings={canManageSettingsByConv?.[activeConversation.id]}
              onToggleCategoryCollapsed={
                onToggleCategoryCollapsed
                  ? (categoryId, nextCollapsed) =>
                      onToggleCategoryCollapsed(activeConversation.id, categoryId, nextCollapsed)
                  : undefined
              }
              onSelectChannel={
                onSelectChannel
                  ? (channelId) => onSelectChannel(activeConversation.id, channelId)
                  : undefined
              }
              onManageChannelPermissions={
                onManageChannelPermissions
                  ? (channel) => onManageChannelPermissions(activeConversation.id, channel)
                  : undefined
              }
              onManageCategoryPermissions={
                onManageCategoryPermissions
                  ? (category) => onManageCategoryPermissions(activeConversation.id, category)
                  : undefined
              }
              onDuplicateChannel={
                onDuplicateChannel
                  ? (channel) => onDuplicateChannel(activeConversation.id, channel)
                  : undefined
              }
              onDeleteChannel={
                onDeleteChannel
                  ? (channel) => onDeleteChannel(activeConversation.id, channel)
                  : undefined
              }
              onSyncCategoryPermissions={
                onSyncCategoryPermissions
                  ? (category) => onSyncCategoryPermissions(activeConversation.id, category)
                  : undefined
              }
              onDeleteCategory={
                onDeleteCategory
                  ? (category) => onDeleteCategory(activeConversation.id, category)
                  : undefined
              }
              onMoveCategory={
                onMoveCategory
                  ? (categoryId, direction) =>
                      onMoveCategory(activeConversation.id, categoryId, direction)
                  : undefined
              }
              onMoveChannel={
                onMoveChannel
                  ? (channelId, direction) =>
                      onMoveChannel(activeConversation.id, channelId, direction)
                  : undefined
              }
              onOpenCommunityOverview={
                onOpenCommunityOverview
                  ? () => onOpenCommunityOverview(activeConversation)
                  : undefined
              }
              onOpenCommunityEvents={
                onOpenCommunityEvents
                  ? () => onOpenCommunityEvents(activeConversation)
                  : undefined
              }
              onBoostCommunity={
                onBoostCommunity ? () => onBoostCommunity(activeConversation) : undefined
              }
              onCopyInviteLink={
                onCopyInviteLink ? () => onCopyInviteLink(activeConversation) : undefined
              }
              onCreateChannel={
                onCreateChannel ? () => onCreateChannel(activeConversation) : undefined
              }
              onCreateCategory={
                onCreateCategory ? () => onCreateCategory(activeConversation) : undefined
              }
              onRefreshChannels={
                onRefreshChannels ? () => onRefreshChannels(activeConversation.id) : undefined
              }
              onExecuteCommand={
                onExecuteCommand
                  ? (command, channelId) =>
                      onExecuteCommand(activeConversation.id, command, channelId)
                  : undefined
              }
              onBack={() => onSelectConversation(null)}
              onLoadOlder={() => onLoadOlderMessages(activeConversation.id)}
              onSendMessage={(p) =>
                onSendMessage(activeConversation.id, {
                  ...p,
                  channelId: p.channelId ?? activeChannelId,
                })
              }
              onRetryMessage={
                onRetryMessage
                  ? (msg) => onRetryMessage(activeConversation.id, msg)
                  : undefined
              }
              onEditMessage={(msgId, txt) => onEditMessage(activeConversation.id, msgId, txt)}
              onDeleteMessage={(msgId) => onDeleteMessage(activeConversation.id, msgId)}
              onToggleReaction={(msgId, emoji) =>
                onToggleReaction(activeConversation.id, msgId, emoji)
              }
              onTogglePinMessage={
                onTogglePinMessage
                  ? (msgId) => onTogglePinMessage(activeConversation.id, msgId)
                  : undefined
              }
              onForwardMessage={onForwardMessage}
              onReportMessage={
                onReportMessage
                  ? (msg, reason) => onReportMessage(activeConversation.id, msg, reason)
                  : undefined
              }
              onTypingSignal={() => onTypingSignal(activeConversation.id)}
              onOpenProfile={onOpenFriendProfile}
              onStartDm={onStartDm}
              onOpenConversation={(convId) => onSelectConversation(convId)}
              onSendFriendRequest={onSendFriendRequest}
              onOpenGroupSettings={(section) => onOpenGroupSettings(activeConversation, section)}
              activeVoiceChannelId={activeVoiceChannelId}
              isJoiningVoice={isJoiningVoice}
              isVoiceScreenSharing={isVoiceScreenSharing}
              localVoiceScreenStream={localVoiceScreenStream}
              remoteVoiceScreenShare={remoteVoiceScreenShare}
              voicePeerStates={voicePeerStates}
              voiceError={voiceError}
              onJoinVoice={(chId) => onJoinVoice(activeConversation.id, chId)}
              onLeaveVoice={onLeaveVoice}
              onToggleMute={onToggleMute}
              onToggleDeafen={onToggleDeafen}
              onToggleVoiceScreenShare={onToggleVoiceScreenShare}
              onDismissVoiceError={onDismissVoiceError}
              registerGroupBackHandler={registerGroupBackHandler}
              onPreviewMedia={onPreviewMedia}
              onOpenFullscreenVideo={onOpenFullscreenVideo}
              isVisible={isVisible}
              chatStreak={streaksByConv?.[activeConversation.id] ?? null}
              onMessagesViewed={
                onMessagesViewed
                  ? (ids) => onMessagesViewed(activeConversation.id, ids)
                  : undefined
              }
            />
          </motion.div>
        ) : (
          <motion.div
            key="home-landing"
            initial={reducedMotion ? false : { opacity: 0.94 }}
            animate={{ opacity: 1 }}
            transition={{ duration: reducedMotion ? 0 : 0.12, ease: [0.16, 1, 0.3, 1] }}
            className="flex-1 flex flex-col h-full w-full bg-[#000000] light:bg-[#F5F5F7] overflow-hidden transition-colors duration-200"
          >
            {/* App Top Header */}
            <header className="px-4 sm:px-6 py-3.5 border-b border-[#303030] light:border-black/10 bg-[#000000]/95 light:bg-white/95 backdrop-blur-md flex items-center justify-between gap-3 shrink-0 transition-colors duration-200">
              <BrandLogo size="sm" />

              <div className="flex items-center gap-2">
                {onOpenCoinCenter && (
                  <button
                    type="button"
                    onClick={onOpenCoinCenter}
                    aria-label={t('home.openCoinCenter')}
                    title={coinSyncing ? 'Syncing latest balance...' : 'Confirmed Coin Balance'}
                    className="min-h-[44px] px-3 rounded-[18px] bg-[#151515] light:bg-[#F1F1F4] border border-[#303030] light:border-black/15 hover:border-white/50 light:hover:border-black/35 text-white light:text-[#0A0A0A] flex items-center justify-center gap-1.5 cursor-pointer press-scale transition-colors"
                  >
                    <Coins className="w-4 h-4 text-white light:text-[#0A0A0A] shrink-0" />
                    <span className="font-mono-tabular text-xs font-bold">
                      {!coinConfirmed && coinSyncing && !(currentUser.coins && currentUser.coins > 0)
                        ? '—'
                        : formatCoins(currentUser.coins ?? 0)}
                    </span>
                    {coinSyncing && !coinConfirmed && (
                      <span
                        aria-label="Syncing coin balance"
                        className="w-1.5 h-1.5 rounded-full bg-white/70 light:bg-black/60 animate-pulse shrink-0"
                      />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={onJumpToNotifications}
                  aria-label={t('home.notificationShortcut')}
                  className="relative min-h-[44px] min-w-[44px] rounded-[18px] bg-[#151515] light:bg-[#F1F1F4] border border-[#303030] light:border-black/15 hover:border-white/40 light:hover:border-black/35 text-white light:text-[#0A0A0A] flex items-center justify-center cursor-pointer press-scale transition-colors"
                >
                  <Bell className="w-4 h-4" />
                  {unreadNotifications > 0 && (
                    <span className="absolute -top-1 -end-1 min-w-[17px] h-[17px] px-1 rounded-full bg-white text-black light:bg-[#0A0A0A] light:text-white font-mono-tabular text-[10px] font-bold flex items-center justify-center ring-2 ring-[#000000] light:ring-white">
                      {unreadNotifications > 99 ? '99+' : unreadNotifications}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={onJumpToProfile}
                  aria-label={t('home.openProfile')}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full cursor-pointer press-scale"
                >
                  <Avatar
                    src={currentUser.avatar_url}
                    name={currentUser.display_name}
                    size="sm"
                    shape="circle"
                    status={currentUser.status}
                    showStatus
                    decorationId={currentUser.equipped_decoration_id}
                  />
                </button>
              </div>
            </header>

            {/* Home Main Content */}
            <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 pb-28 lg:pb-10 relative">
              <div className="max-w-3xl mx-auto space-y-5 relative z-10">
                {workspaceLoading && conversations.length === 0 && acceptedFriends.length === 0 && (
                  <AsyncStateView kind="loading" title="Loading chats and servers..." />
                )}
                {workspaceError && conversations.length === 0 && (
                  <AsyncStateView
                    kind="error"
                    title="Unable to sync workspace"
                    message={workspaceError}
                    onRetry={onRetryWorkspace}
                  />
                )}
                {officialBoardConfig && (
                  <OfficialBoardBanner config={officialBoardConfig} />
                )}
                {/* Segmented Navigation: Friends | Chats | Groups */}
                <nav
                  aria-label="Home sections"
                  className="grid grid-cols-3 gap-1 p-1 rounded-[20px] bg-[#151515] light:bg-[#E7E7EC] border border-[#303030] light:border-black/10"
                >
                  {(
                    [
                      { id: 'friends', label: t('home.friends'), count: 0 },
                      { id: 'chats', label: t('home.chats'), count: unreadChatsCount },
                      { id: 'groups', label: t('home.groups'), count: unreadGroupsCount },
                    ] as const
                  ).map((tab) => {
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`min-h-[42px] rounded-[15px] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer press-scale ${
                          active
                            ? 'bg-white text-[#000000] light:bg-[#0A0A0A] light:text-white'
                            : 'text-[#A0A0A0] light:text-[#555555] hover:text-white light:hover:text-[#0A0A0A]'
                        }`}
                      >
                        <span>{tab.label}</span>
                        {tab.count > 0 && (
                          <span
                            className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-mono-tabular font-bold inline-flex items-center justify-center ${
                              active
                                ? 'bg-[#000000] text-white light:bg-white light:text-black'
                                : 'bg-white/20 text-white light:bg-black/15 light:text-[#0A0A0A]'
                            }`}
                          >
                            {tab.count > 99 ? '99+' : tab.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </nav>

                {/* Contextual Action Row */}
                <section aria-label="Home actions" className="flex items-center justify-between gap-2.5">
                  {searchOpen ? (
                    <div className="flex-1 flex items-center gap-2.5 bg-[#111111] light:bg-white border border-white/20 light:border-black/15 rounded-[18px] px-3.5 min-h-[46px]">
                      <Search className="w-4 h-4 shrink-0" />
                      <input
                        type="text"
                        autoFocus
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={
                          activeTab === 'groups'
                            ? t('home.searchGroupsPlaceholder')
                            : activeTab === 'chats'
                            ? t('home.searchChatsPlaceholder')
                            : t('home.searchFriendsPlaceholder')
                        }
                        className="w-full bg-transparent text-sm text-white light:text-[#0A0A0A] placeholder:text-[#71717A] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setSearchOpen(false);
                        }}
                        aria-label={t('common.close')}
                        className="p-1 opacity-75 hover:opacity-100 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSearchOpen(true)}
                      aria-label={`${t('common.search')} ${activeTab}`}
                      className="min-h-[46px] min-w-[46px] px-3.5 rounded-[18px] bg-[#111111] light:bg-white border border-white/15 light:border-black/12 hover:border-white/35 light:hover:border-black/30 flex items-center justify-center gap-2 cursor-pointer press-scale transition-colors"
                    >
                      <Search className="w-4 h-4" />
                      <span className="text-xs font-medium opacity-80 hidden sm:inline">
                        {t('common.search')}
                      </span>
                    </button>
                  )}

                  {activeTab === 'groups' ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={onOpenJoinGroup}
                        className="min-h-[46px] px-4 rounded-[18px] bg-[#151515] light:bg-white hover:bg-[#1E1E1E] light:hover:bg-[#F1F1F4] border border-[#303030] light:border-black/15 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer press-scale transition-colors"
                      >
                        <Link2 className="w-4 h-4" />
                        <span>{t('home.join')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenCreateGroup}
                        className="min-h-[46px] px-4 rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black light:bg-[#0A0A0A] light:hover:bg-[#222222] light:text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer press-scale transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        <span>{t('home.createGroup')}</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={onOpenAddFriend}
                      className="min-h-[46px] px-4 sm:px-5 rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black light:bg-[#0A0A0A] light:hover:bg-[#222222] light:text-white text-xs sm:text-sm font-bold flex items-center gap-2 press-scale transition-colors cursor-pointer shrink-0"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>{t('home.addFriend')}</span>
                    </button>
                  )}
                </section>

                {/* FRIENDS TAB */}
                {activeTab === 'friends' && (
                  acceptedFriends.length > 0 ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between px-1">
                        <h2 className="font-display text-sm font-bold uppercase tracking-wider">
                          {t('home.friends')} ({acceptedFriends.length})
                        </h2>
                        {searchQuery && (
                          <span className="text-xs text-[#9E9EA8] light:text-[#666666] font-mono-tabular">
                            {t('home.foundCount', { count: filteredFriends.length })}
                          </span>
                        )}
                      </div>

                      {filteredFriends.length === 0 ? (
                        <div className="rounded-[20px] bg-[#111111] light:bg-white border border-white/15 light:border-black/10 p-8 text-center space-y-1.5">
                          <p className="font-display text-base font-semibold">
                            {t('home.noUsersFound')}
                          </p>
                          <p className="text-xs text-[#9E9EA8] light:text-[#666666]">
                            {t('home.noFriendsMatch', { query: searchQuery })}
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {filteredFriends.slice(0, visibleFriendsCount).map((friend) => {
                            const effectiveStatus = friend.show_online_status
                              ? friend.status
                              : 'offline';
                            return (
                              <div
                                key={friend.id}
                                className="p-4 rounded-[20px] bg-[#111111] light:bg-white border border-white/20 light:border-black/10 hover:border-white/40 light:hover:border-black/30 flex items-center justify-between gap-3 shadow-[0_8px_24px_rgba(0,0,0,0.4)] light:shadow-[0_6px_18px_rgba(0,0,0,0.04)] transition-colors"
                              >
                                <div className="flex items-center gap-3.5 min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => onOpenFriendProfile(friend)}
                                    aria-label={`View profile of ${friend.display_name}`}
                                    className="cursor-pointer shrink-0"
                                  >
                                    <Avatar
                                      src={friend.avatar_url}
                                      name={friend.display_name || friend.username || 'Friend'}
                                      size="md"
                                      shape="circle"
                                      status={effectiveStatus}
                                      showStatus
                                      decorationId={friend.equipped_decoration_id}
                                    />
                                  </button>

                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <button
                                        type="button"
                                        onClick={() => onOpenFriendProfile(friend)}
                                        className="font-display font-bold text-base truncate hover:opacity-80 transition-opacity text-start block cursor-pointer"
                                      >
                                        {friend.display_name}
                                      </button>
                                      <StaffTeamBadge
                                        isStaff={friend.is_staff}
                                        label={friend.staff_badge_label}
                                        compact
                                      />
                                      <ProfileTagBadge profile={friend} compact />
                                    </div>
                                    <p className="text-xs text-[#9E9EA8] light:text-[#666666] font-mono-tabular truncate">
                                      @{friend.username || friend.flick_id}
                                    </p>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => void onStartDm(friend.id)}
                                  className="min-h-[42px] px-4 rounded-[18px] bg-[#18181D] light:bg-[#F1F1F4] hover:bg-[#222229] light:hover:bg-[#E4E4EA] border border-white/25 light:border-black/15 text-xs font-bold flex items-center gap-1.5 press-scale transition-colors cursor-pointer shrink-0"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                  <span>{t('home.message')}</span>
                                  <ArrowRight className="w-3.5 h-3.5 rtl-flip" />
                                </button>
                              </div>
                            );
                          })}
                          {filteredFriends.length > visibleFriendsCount && (
                            <button
                              type="button"
                              onClick={() => setVisibleFriendsCount((n) => n + 40)}
                              className="w-full min-h-[42px] rounded-2xl bg-[#15151A] light:bg-[#EAEAEF] border border-white/15 light:border-black/10 text-xs font-semibold hover:border-white/35 cursor-pointer"
                            >
                              Show more friends ({filteredFriends.length - visibleFriendsCount} remaining)
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="min-h-[50vh] flex items-center justify-center">
                      <motion.section
                        aria-label="FLICK CHAT Home"
                        initial={reducedMotion ? false : { opacity: 0, y: 10, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
                        className="w-full max-w-md p-8 sm:p-10 text-center rounded-[24px] bg-[#111111] light:bg-white border border-white/25 light:border-black/10 shadow-[0_24px_60px_rgba(0,0,0,0.6)] light:shadow-[0_12px_36px_rgba(0,0,0,0.06)]"
                      >
                        <div className="w-14 h-14 rounded-full bg-[#18181D] light:bg-[#F1F1F4] border border-white/30 light:border-black/15 flex items-center justify-center mx-auto mb-5">
                          <UserPlus className="w-6 h-6" />
                        </div>
                        <h1 className="font-display text-2xl font-bold tracking-tight">
                          {t('home.noFriendsTitle')}
                        </h1>
                        <p className="mt-2 text-sm text-[#A1A1AA] light:text-[#555555] leading-relaxed">
                          {t('home.noFriendsBody')}
                        </p>
                        <div className="mt-7">
                          <button
                            type="button"
                            onClick={onOpenAddFriend}
                            className="w-full min-h-[50px] px-6 rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black light:bg-[#0A0A0A] light:hover:bg-[#222222] light:text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer press-scale transition-colors"
                          >
                            <UserPlus className="w-4 h-4" />
                            <span>{t('home.addFriend')}</span>
                            <ArrowRight className="w-4 h-4 rtl-flip" />
                          </button>
                        </div>
                      </motion.section>
                    </div>
                  )
                )}

                {/* CHATS TAB (DMs) */}
                {activeTab === 'chats' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between px-1">
                      <h2 className="font-display text-sm font-bold uppercase tracking-wider">
                        {t('home.directMessages', { count: dmConversations.length })}
                      </h2>
                    </div>

                    {filteredDms.length === 0 ? (
                      <div className="rounded-[20px] bg-[#111111] light:bg-white border border-white/15 light:border-black/10 p-8 text-center space-y-2">
                        <MessageSquare className="w-7 h-7 text-[#71717A] mx-auto" />
                        <p className="font-display text-base font-semibold">
                          {t('home.noDmsTitle')}
                        </p>
                        <p className="text-xs text-[#9E9EA8] light:text-[#666666]">
                          {t('home.noDmsBody')}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {filteredDms.map((conv) => {
                          const peerName = conv.peer?.display_name || conv.name || 'Player';
                          const unread = conv.unread_count || 0;
                          const lastPreview =
                            conv.last_message?.content ||
                            (conv.last_message?.message_type === 'gif'
                              ? t('home.gifLabel')
                              : conv.last_message?.message_type === 'sticker'
                              ? t('home.stickerLabel')
                              : conv.last_message?.attachment_name || t('home.noMessagesYet'));
                          return (
                            <button
                              key={conv.id}
                              type="button"
                              onClick={() => onSelectConversation(conv.id)}
                              className="w-full text-start p-4 rounded-[20px] bg-[#111111] light:bg-white border border-white/15 light:border-black/10 hover:border-white/40 light:hover:border-black/30 flex items-center justify-between gap-3 cursor-pointer press-scale transition-colors"
                            >
                              <div className="flex items-center gap-3.5 min-w-0">
                                <Avatar
                                  src={conv.peer?.avatar_url ?? null}
                                  name={peerName}
                                  size="md"
                                  shape="circle"
                                  status={conv.peer?.show_online_status ? conv.peer?.status : 'offline'}
                                  showStatus
                                  decorationId={conv.peer?.equipped_decoration_id}
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <p className="font-display font-bold text-base truncate">
                                      {peerName}
                                    </p>
                                    <StaffTeamBadge
                                      isStaff={conv.peer?.is_staff}
                                      label={conv.peer?.staff_badge_label}
                                      compact
                                    />
                                    <ProfileTagBadge profile={conv.peer} compact />
                                  </div>
                                  <p className="text-xs text-[#9E9EA8] light:text-[#666666] truncate">
                                    {lastPreview}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                {(streaksByConv?.[conv.id]?.currentStreak ?? 0) > 0 && (
                                  <StreakFlameBadge
                                    streak={streaksByConv![conv.id]}
                                    reducedMotion={reducedMotion}
                                  />
                                )}
                                {unread > 0 && (
                                  <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-white text-black light:bg-[#0A0A0A] light:text-white text-[11px] font-mono-tabular font-bold flex items-center justify-center">
                                    {unread > 99 ? '99+' : unread}
                                  </span>
                                )}
                                <ArrowRight className="w-4 h-4 text-[#71717A] rtl-flip" />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* GROUPS TAB */}
                {activeTab === 'groups' && (
                  <div className="space-y-6">
                    {groupFeedback && (
                      <div className="rounded-2xl bg-white/10 light:bg-black/5 border border-white/25 light:border-black/15 px-4 py-2.5 text-xs flex items-center justify-between gap-2">
                        <span>{groupFeedback}</span>
                        <button
                          type="button"
                          onClick={() => setGroupFeedback(null)}
                          aria-label={t('common.dismiss')}
                          className="cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {/* Servers Hero Card */}
                    <section className="rounded-[22px] bg-[#121215] light:bg-white border border-white/[0.09] light:border-black/10 p-4 sm:p-5 space-y-4">
                      <div>
                        <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight">
                          {t('home.serverHeroTitle')}
                        </h2>
                        <p className="mt-1 text-xs sm:text-sm text-[#A0A0A0] light:text-[#555555] leading-relaxed">
                          {t('home.serverHeroBody')}
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={onOpenCreateGroup}
                          className="p-3.5 sm:p-4 rounded-[20px] bg-[#1A1A1E] light:bg-[#F5F5F7] border border-white/[0.09] light:border-black/10 hover:border-white/22 light:hover:border-black/25 text-start flex flex-col gap-2.5 cursor-pointer press-scale transition-colors"
                        >
                          <span className="w-10 h-10 rounded-[14px] bg-black light:bg-white border border-white/[0.09] light:border-black/10 flex items-center justify-center">
                            <Users className="w-5 h-5" />
                          </span>
                          <div>
                            <p className="font-display text-sm font-bold leading-snug">
                              {t('home.justToHangout')}
                            </p>
                            <p className="mt-1 text-[11px] text-[#A0A0A0] light:text-[#555555] leading-snug line-clamp-3">
                              {t('home.justToHangoutDesc')}
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={onOpenCreateGroup}
                          className="p-3.5 sm:p-4 rounded-[20px] bg-[#1A1A1E] light:bg-[#F5F5F7] border border-white/[0.09] light:border-black/10 hover:border-white/22 light:hover:border-black/25 text-start flex flex-col gap-2.5 cursor-pointer press-scale transition-colors"
                        >
                          <span className="w-10 h-10 rounded-[14px] bg-black light:bg-white border border-white/[0.09] light:border-black/10 flex items-center justify-center">
                            <Gamepad2 className="w-5 h-5" />
                          </span>
                          <div>
                            <p className="font-display text-sm font-bold leading-snug">
                              {t('home.forGaming')}
                            </p>
                            <p className="mt-1 text-[11px] text-[#A0A0A0] light:text-[#555555] leading-snug line-clamp-3">
                              {t('home.forGamingDesc')}
                            </p>
                          </div>
                        </button>
                      </div>

                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={onOpenCreateGroup}
                          className="w-full min-h-[46px] px-4 rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black light:bg-[#0A0A0A] light:hover:bg-[#222222] light:text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer press-scale transition-colors"
                        >
                          <Plus className="w-4 h-4" />
                          <span>{t('home.createServer')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={onOpenJoinGroup}
                          className="w-full min-h-[44px] px-4 rounded-[18px] bg-[#1A1A1E] light:bg-[#F1F1F4] hover:bg-[#242429] light:hover:bg-[#E4E4EA] border border-white/[0.09] light:border-black/10 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer press-scale transition-colors"
                        >
                          <Link2 className="w-4 h-4" />
                          <span>{t('home.haveInviteLink')}</span>
                        </button>
                      </div>
                    </section>

                    {/* My Groups */}
                    <section className="space-y-3">
                      <div className="flex items-center justify-between px-1">
                        <h2 className="font-display text-sm font-bold uppercase tracking-wider">
                          {t('home.yourGroups', { count: myGroups.length })}
                        </h2>
                      </div>

                      {filteredGroups.length === 0 ? (
                        <div className="rounded-[20px] bg-[#121215] light:bg-white border border-white/[0.09] light:border-black/10 p-6 text-center space-y-2">
                          <p className="font-display text-sm font-bold">
                            {t('home.noGroupsTitle')}
                          </p>
                          <p className="text-xs text-[#A0A0A0] light:text-[#555555]">
                            {t('home.noGroupsBody')}
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {filteredGroups.map((group) => {
                            const memberCount = group.members?.length ?? 0;
                            const unread = group.unread_count || 0;
                            return (
                              <div
                                key={group.id}
                                className="p-4 rounded-[20px] bg-[#121215] light:bg-white border border-white/[0.09] light:border-black/10 hover:border-white/22 light:hover:border-black/25 flex items-center justify-between gap-3 transition-colors"
                              >
                                <button
                                  type="button"
                                  onClick={() => onSelectConversation(group.id)}
                                  className="flex items-center gap-3.5 min-w-0 flex-1 text-start cursor-pointer"
                                >
                                  <Avatar
                                    src={group.icon_url ?? null}
                                    name={group.name || 'Group'}
                                    size="md"
                                    shape="rounded"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                      <p className="font-display font-bold text-base truncate">
                                        {group.name}
                                      </p>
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
                                      {unread > 0 && (
                                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-white text-black light:bg-[#0A0A0A] light:text-white text-[10px] font-mono-tabular font-bold inline-flex items-center justify-center shrink-0">
                                          {unread > 99 ? '99+' : unread}
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-xs text-[#A0A0A0] light:text-[#555555] truncate">
                                      {pluralize(memberCount, 'home.memberOne', 'home.memberOther')}
                                      {group.description ? ` · ${group.description}` : ''}
                                    </p>
                                  </div>
                                </button>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => onOpenGroupSettings(group)}
                                    aria-label={`Group settings for ${group.name}`}
                                    className="min-h-[40px] min-w-[40px] rounded-[14px] bg-[#1E1E1E] light:bg-[#F1F1F4] border border-[#303030] light:border-black/12 text-[#A0A0A0] light:text-[#555555] hover:text-white light:hover:text-[#0A0A0A] flex items-center justify-center cursor-pointer transition-colors"
                                  >
                                    <Settings className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onSelectConversation(group.id)}
                                    aria-label={`Open ${group.name}`}
                                    className="min-h-[40px] px-3.5 rounded-xl bg-white text-[#080808] light:bg-[#0A0A0A] light:text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer press-scale"
                                  >
                                    <span>{t('common.open')}</span>
                                    <ArrowRight className="w-3.5 h-3.5 rtl-flip" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>

                    {/* Join communities (Public Discovery) */}
                    {filteredPublicGroups.length > 0 && (
                      <section className="space-y-3">
                        <div className="px-1">
                          <h2 className="font-display text-base font-bold">
                            {t('home.joinCommunities')}
                          </h2>
                          <p className="text-xs text-[#A0A0A0] light:text-[#555555] mt-0.5">
                            {t('home.joinCommunitiesBody')}
                          </p>
                        </div>
                        <div className="space-y-3">
                          {filteredPublicGroups.map((group) => {
                            const pubMemberCount = group.members?.length ?? 0;
                            const pubOnlineCount = (group.members ?? []).filter(
                              (m) => m.profile?.show_online_status && m.profile?.status === 'online'
                            ).length;
                            const hasBanner = isSafeMediaUrl(group.banner_url);
                            return (
                              <div
                                key={group.id}
                                className="rounded-[20px] bg-[#151515] light:bg-white border border-[#303030] light:border-black/10 overflow-hidden hover:border-white/35 light:hover:border-black/25 transition-colors"
                              >
                                {hasBanner && (
                                  <div className="h-24 w-full relative overflow-hidden border-b border-[#303030] light:border-black/10">
                                    <img
                                      src={group.banner_url!}
                                      alt={`${group.name || 'Community'} banner`}
                                      loading="lazy"
                                      decoding="async"
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover"
                                    />
                                    <div className="absolute inset-0 bg-gradient-to-t from-[#151515] light:from-white via-black/25 light:via-white/25 to-transparent" />
                                  </div>
                                )}
                                <div className="p-4 space-y-3">
                                  <div className="flex items-start gap-3">
                                    <Avatar
                                      src={group.icon_url ?? null}
                                      name={group.name || 'Group'}
                                      size="md"
                                      shape="rounded"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <p className="font-display font-bold text-base truncate">
                                          {group.name}
                                        </p>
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
                                        {group.is_verified && (
                                          <BadgeCheck className="w-4 h-4 shrink-0" />
                                        )}
                                      </div>
                                      <p className="text-xs text-[#A0A0A0] light:text-[#555555] line-clamp-2 mt-0.5">
                                        {group.description || t('home.publicServerFallback')}
                                      </p>
                                      {pubMemberCount > 0 && (
                                        <div className="flex items-center gap-3 mt-1.5 text-[11px] text-[#A0A0A0] light:text-[#666666] font-mono-tabular">
                                          <span className="inline-flex items-center gap-1">
                                            <span className="w-1.5 h-1.5 rounded-full bg-white light:bg-[#0A0A0A]" />
                                            {t('home.onlineCount', { count: pubOnlineCount })}
                                          </span>
                                          <span className="inline-flex items-center gap-1">
                                            <span className="w-1.5 h-1.5 rounded-full bg-neutral-500" />
                                            {pluralize(pubMemberCount, 'home.memberOne', 'home.memberOther')}
                                          </span>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={joiningGroupId === group.id}
                                    onClick={() => void handleJoinPublic(group)}
                                    className="w-full min-h-[40px] px-4 rounded-[14px] bg-[#1E1E1E] light:bg-[#F1F1F4] hover:bg-white light:hover:bg-[#0A0A0A] border border-[#303030] light:border-black/12 hover:border-white light:hover:border-[#0A0A0A] text-white light:text-[#0A0A0A] hover:text-black light:hover:text-white text-xs font-bold cursor-pointer press-scale transition-colors disabled:opacity-50"
                                  >
                                    {joiningGroupId === group.id ? t('common.joining') : t('home.join')}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    )}
                  </div>
                )}
              </div>
            </main>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
