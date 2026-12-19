import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Bell, MessageSquare, Search, UserPlus, X } from 'lucide-react';
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';
import { ChatThread } from './ChatThread';
import type {
  CommunityAnnouncement,
  Conversation,
  Friendship,
  GamingEvent,
  Message,
  Profile,
  TeamRecruitment,
  VoiceParticipant,
} from '../types/flick';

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
      messageType?: 'text' | 'announcement';
      replyToId?: string | null;
      attachmentFile?: File | null;
      voiceBlob?: { file: File; durationSeconds: number } | null;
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
  onOpenGroupSettings: (group: Conversation) => void;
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
  redGlowBorders,
  onSelectConversation,
  onSelectChannel,
  onJumpToNotifications,
  onJumpToProfile,
  onOpenAddFriend,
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
  onJoinVoice,
  onLeaveVoice,
  onToggleMute,
  onToggleDeafen,
  onPreviewMedia,
  isVisible = true,
  onMessagesViewed,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);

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
    return friendships
      .filter((f) => f.status === 'accepted' && Boolean(f.peer))
      .map((f) => f.peer as Profile);
  }, [friendships]);

  const filteredFriends = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return acceptedFriends;
    return acceptedFriends.filter((p) => {
      const name = (p.display_name || '').toLowerCase();
      const username = (p.username || '').toLowerCase();
      const flickId = (p.flick_id || '').toLowerCase();
      return name.includes(q) || username.includes(q) || flickId.includes(q);
    });
  }, [acceptedFriends, searchQuery]);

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
              channels={activeConversation.channels ?? []}
              activeChannelId={activeChannelId}
              onSelectChannel={
                onSelectChannel
                  ? (channelId) => onSelectChannel(activeConversation.id, channelId)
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
              onOpenGroupSettings={() => onOpenGroupSettings(activeConversation)}
              onJoinVoice={() => onJoinVoice(activeConversation.id)}
              onLeaveVoice={onLeaveVoice}
              onToggleMute={onToggleMute}
              onToggleDeafen={onToggleDeafen}
              onPreviewMedia={onPreviewMedia}
              isVisible={isVisible}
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
            className="flex-1 flex flex-col h-full w-full bg-[#050505] overflow-hidden"
          >
            {/* App Top Header */}
            <header className="px-4 sm:px-6 py-3.5 border-b border-white/[0.08] bg-[#0A0A0C]/90 backdrop-blur-md flex items-center justify-between gap-3 shrink-0">
              <BrandLogo size="sm" />

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onJumpToNotifications}
                  aria-label="Notification shortcut"
                  className="relative min-h-[44px] min-w-[44px] rounded-[18px] bg-[#111111] border border-white/[0.12] hover:border-white/30 text-white flex items-center justify-center cursor-pointer press-scale"
                >
                  <Bell className="w-4 h-4 text-white" />
                  {unreadNotifications > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#E51E2A] text-white font-mono-tabular text-[10px] font-bold flex items-center justify-center ring-2 ring-[#050505]">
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
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-35"
                style={{
                  background:
                    'radial-gradient(circle at 50% 20%, rgba(229, 30, 42, 0.1), transparent 60%)',
                }}
              />

              <div className="max-w-3xl mx-auto space-y-5 relative z-10">
                {/* Top Section: Search Icon + Add Friend Button */}
                <section
                  aria-label="Home actions"
                  className="flex items-center justify-between gap-3"
                >
                  {searchOpen ? (
                    <div className="flex-1 flex items-center gap-2.5 bg-[#111111] border border-white/20 rounded-[18px] px-3.5 min-h-[46px]">
                      <Search className="w-4 h-4 text-white shrink-0" />
                      <input
                        type="text"
                        autoFocus
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search friends..."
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
                      aria-label="Search friends"
                      className="min-h-[46px] min-w-[46px] px-3.5 rounded-[18px] bg-[#111111] border border-white/15 hover:border-white/35 text-white flex items-center justify-center gap-2 cursor-pointer press-scale transition-colors"
                    >
                      <Search className="w-4 h-4 text-white" />
                      <span className="text-xs font-medium text-white/80 hidden sm:inline">
                        Search
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onOpenAddFriend}
                    className="min-h-[46px] px-4 sm:px-5 rounded-[18px] bg-[#E51E2A] hover:bg-[#DC2626] text-white text-xs sm:text-sm font-bold flex items-center gap-2 shadow-[0_8px_22px_-6px_rgba(229,30,42,0.55)] press-scale transition-colors cursor-pointer shrink-0"
                  >
                    <UserPlus className="w-4 h-4 text-white" />
                    <span>Add Friend</span>
                  </button>
                </section>

                {/* Friends List OR Centered Empty State */}
                {acceptedFriends.length > 0 ? (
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
                  <div className="min-h-[55vh] flex items-center justify-center">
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
                )}
              </div>
            </main>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
