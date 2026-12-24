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
import { dedupeById, dedupeByKey } from '../lib/dedupe';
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
  onJoinVoice: (convId: string) => Promise<void>;
  onLeaveVoice: () => Promise<void>;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onPreviewMedia: (url: string, alt: string) => void;
  onJoinPublicGroup: (
    codeOrId: string
  ) => Promise<void | { pending?: boolean; message?: string }>;
  isVisible?: boolean;
  onMessagesViewed?: (convId: string, messageIds: string[]) => void;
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
  onLoadOlderMessages,
  onSendMessage,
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
  onJoinVoice,
  onLeaveVoice,
  onToggleMute,
  onToggleDeafen,
  onPreviewMedia,
  onJoinPublicGroup,
  isVisible = true,
  onMessagesViewed,
}) => {
  const [activeTab, setActiveTab] = useState<HomeListTab>('friends');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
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
        setGroupFeedback(res.message || 'Join request sent to group staff.');
      } else {
        setGroupFeedback(`Joined ${group.name}.`);
      }
    } catch (err) {
      setGroupFeedback(err instanceof Error ? err.message : 'Unable to join group.');
    } finally {
      setJoiningGroupId(null);
    }
  };

  return (
    <div className="flex flex-col h-full w-full overflow-hidden bg-[#050505]">
      <AnimatePresence mode="wait">
        {activeConversation ? (
          <motion.div
            key={activeConversation.id}
            initial={reducedMotion ? false : { opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, x: -18 }}
            transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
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
              onOpenGroupSettings={(section) => onOpenGroupSettings(activeConversation, section)}
              onJoinVoice={() => onJoinVoice(activeConversation.id)}
              onLeaveVoice={onLeaveVoice}
              onToggleMute={onToggleMute}
              onToggleDeafen={onToggleDeafen}
              onPreviewMedia={onPreviewMedia}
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
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="flex-1 flex flex-col h-full w-full bg-[#000000] overflow-hidden"
          >
            {/* App Top Header */}
            <header className="px-4 sm:px-6 py-3.5 border-b border-[#303030] bg-[#000000]/95 backdrop-blur-md flex items-center justify-between gap-3 shrink-0">
              <BrandLogo size="sm" />

              <div className="flex items-center gap-2">
                {onOpenCoinCenter && (
                  <button
                    type="button"
                    onClick={onOpenCoinCenter}
                    aria-label="Open Coin Center"
                    className="min-h-[44px] px-3 rounded-[18px] bg-[#151515] border border-[#303030] hover:border-amber-400/60 text-white flex items-center justify-center gap-1.5 cursor-pointer press-scale transition-colors"
                  >
                    <Coins className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="font-mono-tabular text-xs font-bold text-white">
                      {formatCoins(currentUser.coins ?? 1000)}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onJumpToNotifications}
                  aria-label="Notification shortcut"
                  className="relative min-h-[44px] min-w-[44px] rounded-[18px] bg-[#151515] border border-[#303030] hover:border-white/40 text-white flex items-center justify-center cursor-pointer press-scale transition-colors"
                >
                  <Bell className="w-4 h-4 text-white" />
                  {unreadNotifications > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-white text-black font-mono-tabular text-[10px] font-bold flex items-center justify-center ring-2 ring-[#000000]">
                      {unreadNotifications > 99 ? '99+' : unreadNotifications}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={onJumpToProfile}
                  aria-label="Open profile"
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
                {/* Segmented Navigation: Friends | Chats | Groups */}
                <nav
                  aria-label="Home sections"
                  className="grid grid-cols-3 gap-1 p-1 rounded-[20px] bg-[#151515] border border-[#303030]"
                >
                  {(
                    [
                      { id: 'friends', label: 'Friends', count: 0 },
                      { id: 'chats', label: 'Chats', count: unreadChatsCount },
                      { id: 'groups', label: 'Groups', count: unreadGroupsCount },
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
                            ? 'bg-white text-[#000000]'
                            : 'text-[#A0A0A0] hover:text-white'
                        }`}
                      >
                        <span>{tab.label}</span>
                        {tab.count > 0 && (
                          <span
                            className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-mono-tabular font-bold inline-flex items-center justify-center ${
                              active ? 'bg-[#000000] text-white' : 'bg-white/20 text-white'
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
                    <div className="flex-1 flex items-center gap-2.5 bg-[#111111] border border-white/20 rounded-[18px] px-3.5 min-h-[46px]">
                      <Search className="w-4 h-4 text-white shrink-0" />
                      <input
                        type="text"
                        autoFocus
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={
                          activeTab === 'groups'
                            ? 'Search groups...'
                            : activeTab === 'chats'
                            ? 'Search chats...'
                            : 'Search friends...'
                        }
                        className="w-full bg-transparent text-sm text-white placeholder:text-[#71717A] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setSearchOpen(false);
                        }}
                        aria-label="Close search"
                        className="p-1 text-white/70 hover:text-white cursor-pointer"
                      >
                        <X className="w-4 h-4 text-white" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSearchOpen(true)}
                      aria-label={`Search ${activeTab}`}
                      className="min-h-[46px] min-w-[46px] px-3.5 rounded-[18px] bg-[#111111] border border-white/15 hover:border-white/35 text-white flex items-center justify-center gap-2 cursor-pointer press-scale transition-colors"
                    >
                      <Search className="w-4 h-4 text-white" />
                      <span className="text-xs font-medium text-white/80 hidden sm:inline">
                        Search
                      </span>
                    </button>
                  )}

                  {activeTab === 'groups' ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={onOpenJoinGroup}
                        className="min-h-[46px] px-4 rounded-[18px] bg-[#151515] hover:bg-[#1E1E1E] border border-[#303030] hover:border-white/40 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer press-scale transition-colors"
                      >
                        <Link2 className="w-4 h-4 text-white" />
                        <span>Join</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenCreateGroup}
                        className="min-h-[46px] px-4 rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer press-scale transition-colors"
                      >
                        <Plus className="w-4 h-4 text-black" />
                        <span>Create Group</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={onOpenAddFriend}
                      className="min-h-[46px] px-4 sm:px-5 rounded-[18px] bg-[#E51E2A] hover:bg-[#DC2626] text-white text-xs sm:text-sm font-bold flex items-center gap-2 shadow-[0_8px_22px_-6px_rgba(229,30,42,0.55)] press-scale transition-colors cursor-pointer shrink-0"
                    >
                      <UserPlus className="w-4 h-4 text-white" />
                      <span>Add Friend</span>
                    </button>
                  )}
                </section>

                {/* FRIENDS TAB */}
                {activeTab === 'friends' && (
                  acceptedFriends.length > 0 ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between px-1">
                        <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
                          Friends ({acceptedFriends.length})
                        </h2>
                        {searchQuery && (
                          <span className="text-xs text-[#9E9EA8] font-mono-tabular">
                            {filteredFriends.length} found
                          </span>
                        )}
                      </div>

                      {filteredFriends.length === 0 ? (
                        <div className="rounded-[20px] bg-[#111111] border border-white/15 p-8 text-center space-y-1.5">
                          <p className="font-display text-base font-semibold text-white">
                            No users found
                          </p>
                          <p className="text-xs text-[#9E9EA8]">
                            No friends match &ldquo;{searchQuery}&rdquo;.
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {filteredFriends.map((friend) => {
                            const effectiveStatus = friend.show_online_status
                              ? friend.status
                              : 'offline';
                            return (
                              <div
                                key={friend.id}
                                className="p-4 rounded-[20px] bg-[#111111] border border-white/20 hover:border-white/40 flex items-center justify-between gap-3 shadow-[0_8px_24px_rgba(0,0,0,0.5)] transition-colors"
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
                                    <button
                                      type="button"
                                      onClick={() => onOpenFriendProfile(friend)}
                                      className="font-display font-bold text-white text-base truncate hover:text-[#E51E2A] transition-colors text-left block cursor-pointer"
                                    >
                                      {friend.display_name}
                                    </button>
                                    <p className="text-xs text-[#9E9EA8] font-mono-tabular truncate">
                                      @{friend.username || friend.flick_id}
                                    </p>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => void onStartDm(friend.id)}
                                  className="min-h-[42px] px-4 rounded-[18px] bg-[#18181D] hover:bg-[#222229] border border-white/25 hover:border-white/50 text-white text-xs font-bold flex items-center gap-1.5 press-scale transition-colors cursor-pointer shrink-0"
                                >
                                  <MessageSquare className="w-3.5 h-3.5 text-white" />
                                  <span>Message</span>
                                  <ArrowRight className="w-3.5 h-3.5 text-white" />
                                </button>
                              </div>
                            );
                          })}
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
                        className="w-full max-w-md p-8 sm:p-10 text-center rounded-[24px] bg-[#111111] border border-white/25 shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
                      >
                        <div className="w-14 h-14 rounded-full bg-[#18181D] border border-white/30 flex items-center justify-center mx-auto mb-5 text-white">
                          <UserPlus className="w-6 h-6 text-white" />
                        </div>
                        <h1 className="font-display text-2xl font-bold tracking-tight text-white">
                          No friends yet
                        </h1>
                        <p className="mt-2 text-sm text-[#A1A1AA] leading-relaxed">
                          Connect with real players by username, manage requests, and jump straight into private messaging.
                        </p>
                        <div className="mt-7">
                          <button
                            type="button"
                            onClick={onOpenAddFriend}
                            className="w-full min-h-[50px] px-6 rounded-[18px] bg-[#E51E2A] hover:bg-[#DC2626] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-[0_12px_28px_-8px_rgba(229,30,42,0.6)] cursor-pointer press-scale transition-colors"
                          >
                            <UserPlus className="w-4 h-4 text-white" />
                            <span>Add Friend</span>
                            <ArrowRight className="w-4 h-4 text-white" />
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
                      <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
                        Direct Messages ({dmConversations.length})
                      </h2>
                    </div>

                    {filteredDms.length === 0 ? (
                      <div className="rounded-[20px] bg-[#111111] border border-white/15 p-8 text-center space-y-2">
                        <MessageSquare className="w-7 h-7 text-[#71717A] mx-auto" />
                        <p className="font-display text-base font-semibold text-white">
                          No direct messages yet
                        </p>
                        <p className="text-xs text-[#9E9EA8]">
                          Tap Message on any friend to start a conversation.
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
                              ? 'GIF'
                              : conv.last_message?.message_type === 'sticker'
                              ? 'Sticker'
                              : conv.last_message?.attachment_name || 'No messages yet');
                          return (
                            <button
                              key={conv.id}
                              type="button"
                              onClick={() => onSelectConversation(conv.id)}
                              className="w-full text-left p-4 rounded-[20px] bg-[#111111] border border-white/15 hover:border-sky-400/50 flex items-center justify-between gap-3 cursor-pointer press-scale transition-colors"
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
                                  <p className="font-display font-bold text-white text-base truncate">
                                    {peerName}
                                  </p>
                                  <p className="text-xs text-[#9E9EA8] truncate">{lastPreview}</p>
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
                                  <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-sky-500 text-[#031321] text-[11px] font-mono-tabular font-bold flex items-center justify-center">
                                    {unread > 99 ? '99+' : unread}
                                  </span>
                                )}
                                <ArrowRight className="w-4 h-4 text-[#71717A]" />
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
                      <div className="rounded-2xl bg-white/10 border border-white/25 px-4 py-2.5 text-xs text-white flex items-center justify-between gap-2">
                        <span>{groupFeedback}</span>
                        <button
                          type="button"
                          onClick={() => setGroupFeedback(null)}
                          aria-label="Dismiss group notice"
                          className="cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {/* Servers Hero Card — matches uploaded video in pure B&W */}
                    <section className="rounded-[22px] bg-[#121215] border border-white/[0.09] p-4 sm:p-5 space-y-4">
                      <div>
                        <h2 className="font-display text-lg sm:text-xl font-bold text-white tracking-tight">
                          Create a place for you and your friends
                        </h2>
                        <p className="mt-1 text-xs sm:text-sm text-[#A0A0A0] leading-relaxed">
                          Servers are where you and your friends hang out. Make yours and start talking.
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={onOpenCreateGroup}
                          className="p-3.5 sm:p-4 rounded-[20px] bg-[#1A1A1E] border border-white/[0.09] hover:border-white/22 text-left flex flex-col gap-2.5 cursor-pointer press-scale transition-colors"
                        >
                          <span className="w-10 h-10 rounded-[14px] bg-black border border-white/[0.09] flex items-center justify-center text-white">
                            <Users className="w-5 h-5" />
                          </span>
                          <div>
                            <p className="font-display text-sm font-bold text-white leading-snug">
                              Just to hangout
                            </p>
                            <p className="mt-1 text-[11px] text-[#A0A0A0] leading-snug line-clamp-3">
                              A private hangout for you and your people — no theme required.
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={onOpenCreateGroup}
                          className="p-3.5 sm:p-4 rounded-[20px] bg-[#1A1A1E] border border-white/[0.09] hover:border-white/22 text-left flex flex-col gap-2.5 cursor-pointer press-scale transition-colors"
                        >
                          <span className="w-10 h-10 rounded-[14px] bg-black border border-white/[0.09] flex items-center justify-center text-white">
                            <Gamepad2 className="w-5 h-5" />
                          </span>
                          <div>
                            <p className="font-display text-sm font-bold text-white leading-snug">
                              For gaming
                            </p>
                            <p className="mt-1 text-[11px] text-[#A0A0A0] leading-snug line-clamp-3">
                              A home base for your squad to squad up, share clips, and talk strats.
                            </p>
                          </div>
                        </button>
                      </div>

                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={onOpenCreateGroup}
                          className="w-full min-h-[46px] px-4 rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black text-sm font-bold flex items-center justify-center gap-2 cursor-pointer press-scale transition-colors"
                        >
                          <Plus className="w-4 h-4 text-black" />
                          <span>Create a server</span>
                        </button>
                        <button
                          type="button"
                          onClick={onOpenJoinGroup}
                          className="w-full min-h-[44px] px-4 rounded-[18px] bg-[#1A1A1E] hover:bg-[#242429] border border-white/[0.09] hover:border-white/22 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer press-scale transition-colors"
                        >
                          <Link2 className="w-4 h-4 text-white" />
                          <span>I have an invite link</span>
                        </button>
                      </div>
                    </section>

                    {/* My Groups */}
                    <section className="space-y-3">
                      <div className="flex items-center justify-between px-1">
                        <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
                          Your Groups ({myGroups.length})
                        </h2>
                      </div>

                      {filteredGroups.length === 0 ? (
                        <div className="rounded-[20px] bg-[#121215] border border-white/[0.09] p-6 text-center space-y-2">
                          <p className="font-display text-sm font-bold text-white">
                            No groups yet
                          </p>
                          <p className="text-xs text-[#A0A0A0]">
                            Create your first server above or join with an invite link.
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
                                className="p-4 rounded-[20px] bg-[#121215] border border-white/[0.09] hover:border-white/22 flex items-center justify-between gap-3 transition-colors"
                              >
                                <button
                                  type="button"
                                  onClick={() => onSelectConversation(group.id)}
                                  className="flex items-center gap-3.5 min-w-0 flex-1 text-left cursor-pointer"
                                >
                                  <Avatar
                                    src={group.icon_url ?? null}
                                    name={group.name || 'Group'}
                                    size="md"
                                    shape="rounded"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                      <p className="font-display font-bold text-white text-base truncate">
                                        {group.name}
                                      </p>
                                      {unread > 0 && (
                                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-white text-black text-[10px] font-mono-tabular font-bold inline-flex items-center justify-center shrink-0">
                                          {unread > 99 ? '99+' : unread}
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-xs text-[#A0A0A0] truncate">
                                      {memberCount} member{memberCount === 1 ? '' : 's'}
                                      {group.description ? ` · ${group.description}` : ''}
                                    </p>
                                  </div>
                                </button>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => onOpenGroupSettings(group)}
                                    aria-label={`Group settings for ${group.name}`}
                                    className="min-h-[40px] min-w-[40px] rounded-[14px] bg-[#1E1E1E] hover:bg-[#2A2A2A] border border-[#303030] hover:border-white/35 text-[#A0A0A0] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                                  >
                                    <Settings className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onSelectConversation(group.id)}
                                    aria-label={`Open ${group.name}`}
                                    className="min-h-[40px] px-3.5 rounded-xl bg-white text-[#080808] text-xs font-bold inline-flex items-center gap-1 cursor-pointer press-scale"
                                  >
                                    <span>Open</span>
                                    <ArrowRight className="w-3.5 h-3.5" />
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
                          <h2 className="font-display text-base font-bold text-white">
                            Join communities
                          </h2>
                          <p className="text-xs text-[#A0A0A0] mt-0.5">
                            Check out these servers we think you&apos;ll like. Find tips, teammates, and more.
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
                                className="rounded-[20px] bg-[#151515] border border-[#303030] overflow-hidden hover:border-white/35 transition-colors"
                              >
                                {hasBanner && (
                                  <div className="h-24 w-full relative overflow-hidden border-b border-[#303030]">
                                    <img
                                      src={group.banner_url!}
                                      alt={`${group.name || 'Community'} banner`}
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover"
                                    />
                                    <div className="absolute inset-0 bg-gradient-to-t from-[#151515] via-black/25 to-transparent" />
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
                                        <p className="font-display font-bold text-white text-base truncate">
                                          {group.name}
                                        </p>
                                        {group.is_verified && (
                                          <BadgeCheck className="w-4 h-4 text-white shrink-0" />
                                        )}
                                      </div>
                                      <p className="text-xs text-[#A0A0A0] line-clamp-2 mt-0.5">
                                        {group.description || 'Public FLICK CHAT community server.'}
                                      </p>
                                      {pubMemberCount > 0 && (
                                        <div className="flex items-center gap-3 mt-1.5 text-[11px] text-[#A0A0A0] font-mono-tabular">
                                          <span className="inline-flex items-center gap-1">
                                            <span className="w-1.5 h-1.5 rounded-full bg-white" />
                                            {pubOnlineCount} Online
                                          </span>
                                          <span className="inline-flex items-center gap-1">
                                            <span className="w-1.5 h-1.5 rounded-full bg-neutral-500" />
                                            {pubMemberCount} {pubMemberCount === 1 ? 'Member' : 'Members'}
                                          </span>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={joiningGroupId === group.id}
                                    onClick={() => void handleJoinPublic(group)}
                                    className="w-full min-h-[40px] px-4 rounded-[14px] bg-[#1E1E1E] hover:bg-white border border-[#303030] hover:border-white text-white hover:text-black text-xs font-bold cursor-pointer press-scale transition-colors disabled:opacity-50"
                                  >
                                    {joiningGroupId === group.id ? 'Joining...' : 'Join'}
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
