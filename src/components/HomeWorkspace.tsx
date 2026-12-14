import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  MessageSquare,
  Search,
  UserPlus,
} from 'lucide-react';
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
}

export const HomeWorkspace: React.FC<HomeWorkspaceProps> = ({
  currentUser,
  friendships,
  conversations,
  recommendedPlayers,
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
}) => {
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');

  const acceptedFriends = useMemo(
    () => friendships.filter((f) => f.status === 'accepted' && f.peer),
    [friendships]
  );

  const onlineFriendsCount = useMemo(
    () => acceptedFriends.filter((f) => f.peer && f.peer.status !== 'offline').length,
    [acceptedFriends]
  );

  const q = search.trim().toLowerCase();

  const allPlayers = useMemo(() => {
    const map = new Map<string, Profile>();
    for (const f of acceptedFriends) {
      if (f.peer) map.set(f.peer.id, f.peer);
    }
    for (const p of recommendedPlayers) {
      if (!map.has(p.id) && p.id !== currentUser.id) {
        map.set(p.id, p);
      }
    }
    return Array.from(map.values());
  }, [acceptedFriends, recommendedPlayers, currentUser.id]);

  const filteredPlayers = useMemo(() => {
    if (!q) return allPlayers;
    return allPlayers.filter(
      (p) =>
        p.display_name.toLowerCase().includes(q) ||
        (p.username || '').toLowerCase().includes(q)
    );
  }, [allPlayers, q]);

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

  return (
    <div className="flex h-full w-full overflow-hidden bg-black">
      {/* Left Players Directory Column */}
      <section
        aria-label="Players Directory"
        className={`w-full lg:w-[400px] xl:w-[430px] shrink-0 flex flex-col border-r border-[#292929] bg-black ${
          activeConversation ? 'hidden lg:flex' : 'flex'
        }`}
      >
        {/* Top Header */}
        <header className="px-4 pt-4 pb-3.5 border-b border-[#292929] bg-[#0A0A0A] space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <BrandLogo size="sm" />

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSearchOpen((v) => !v)}
                aria-label="Search"
                className={`min-h-[40px] min-w-[40px] rounded-xl border flex items-center justify-center cursor-pointer press-scale ${
                  searchOpen
                    ? 'bg-white border-white text-black'
                    : 'bg-[#111111] border-[#292929] text-[#B3B3B3] hover:text-white'
                }`}
              >
                <Search className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onJumpToNotifications}
                aria-label="Notification shortcut"
                className="relative min-h-[40px] min-w-[40px] rounded-xl bg-[#111111] border border-[#292929] text-[#B3B3B3] hover:text-white flex items-center justify-center cursor-pointer press-scale"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-white text-black font-mono-tabular text-[10px] font-bold flex items-center justify-center">
                    {unreadNotifications > 9 ? '9+' : unreadNotifications}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={onJumpToProfile}
                aria-label="Open profile"
                className="cursor-pointer press-scale"
              >
                <Avatar
                  src={currentUser.avatar_url}
                  name={currentUser.display_name}
                  size="sm"
                  status={currentUser.status}
                  showStatus
                />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl bg-[#111111] border border-[#292929]">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">
                Welcome back, <span className="text-white">{currentUser.display_name}</span>
              </p>
              <p className="text-[11px] font-mono-tabular text-[#777777] truncate mt-0.5">
                {currentUser.username ? `@${currentUser.username} · ` : ''}
                {onlineFriendsCount} online
              </p>
            </div>

            <button
              type="button"
              onClick={onOpenAddFriend}
              className="min-h-[36px] px-3 rounded-xl bg-[#181818] hover:bg-[#222222] border border-[#292929] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer press-scale shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5 text-white" />
              <span>Add Friend</span>
            </button>
          </div>

          <AnimatePresence>
            {searchOpen && (
              <motion.div
                initial={reducedMotion ? false : { opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -6 }}
                className="relative"
              >
                <Search className="w-4 h-4 text-[#777777] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter players by name or username..."
                  className="w-full min-h-[40px] pl-10 pr-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
                />
              </motion.div>
            )}
          </AnimatePresence>
        </header>

        {/* Players Directory List */}
        <div className="flex-1 smooth-scroll-y px-3 py-3.5 pb-28 lg:pb-4 space-y-2.5">
          <div className="px-1 pb-1 flex items-center justify-between">
            <span className="text-xs font-semibold text-[#B3B3B3]">
              Players &amp; Teammates ({filteredPlayers.length})
            </span>
            <span className="text-[11px] font-mono-tabular text-[#777777]">
              Tap to chat, call or send media
            </span>
          </div>

          {filteredPlayers.length === 0 ? (
            <div className="p-8 text-center fc-card space-y-3">
              <p className="font-display text-sm font-semibold text-white">No players found</p>
              <p className="text-xs text-[#B3B3B3]">
                Try searching with another username or add friends to connect.
              </p>
              <button
                type="button"
                onClick={onOpenAddFriend}
                className="mt-2 min-h-[40px] px-4 rounded-xl bg-[#DC2626] text-white text-xs font-semibold cursor-pointer"
              >
                Add Friend
              </button>
            </div>
          ) : (
            filteredPlayers.map((player) => (
              <div
                key={player.id}
                className="p-3.5 rounded-2xl fc-card fc-card-interactive flex items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => onOpenFriendProfile(player)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <Avatar
                    src={player.avatar_url}
                    name={player.display_name}
                    size="md"
                    status={player.show_online_status ? player.status : undefined}
                    showStatus={Boolean(player.show_online_status)}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">
                      {player.display_name}
                    </p>
                    <p className="text-[11px] font-mono-tabular text-[#B3B3B3] truncate mt-0.5">
                      {player.username ? `@${player.username} · ` : ''}
                      {player.status}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  aria-label={`Chat with ${player.display_name}`}
                  onClick={() => void onStartDm(player.id)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#181818] border border-[#292929] hover:border-white text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer press-scale shrink-0"
                >
                  <MessageSquare className="w-4 h-4 text-white" />
                  <span>Message</span>
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Right Active Conversation Panel */}
      <main
        className={`flex-1 flex flex-col min-w-0 bg-black ${
          activeConversation ? 'flex' : 'hidden lg:flex'
        }`}
      >
        <AnimatePresence mode="wait">
          {activeConversation ? (
            <motion.div
              key={activeConversation.id}
              initial={reducedMotion ? false : { opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, x: -18 }}
              transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="h-full"
            >
              <ChatThread
                conversation={activeConversation}
                currentUser={currentUser}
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
              />
            </motion.div>
          ) : (
            <motion.div
              key="home-empty-stage"
              initial={reducedMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex-1 flex flex-col items-center justify-center p-8 text-center"
            >
              <div
                className={`max-w-md p-8 ${
                  redGlowBorders
                    ? 'fc-red-border'
                    : 'rounded-2xl bg-[#111111] border border-[#292929]'
                }`}
              >
                <div className="flex justify-center mb-5">
                  <BrandLogo size="lg" layout="stacked" />
                </div>
                <h2 className="font-display text-xl font-bold text-white text-balance">
                  Select a Player to Start Chatting
                </h2>
                <p className="mt-2.5 text-sm text-[#B3B3B3] leading-relaxed">
                  Tap <span className="text-white font-semibold">Message</span> on any teammate from the directory to start chatting, make voice/video calls, send voice notes, and share images.
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={onOpenAddFriend}
                    className="min-h-[44px] px-5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-xs font-semibold text-white flex items-center gap-2 cursor-pointer press-scale"
                  >
                    <UserPlus className="w-4 h-4 text-white" />
                    Add Friend
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
};
