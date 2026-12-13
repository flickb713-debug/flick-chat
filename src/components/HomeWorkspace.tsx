import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BadgeCheck,
  Bell,
  Calendar,
  ChevronRight,
  Compass,
  Flame,
  Megaphone,
  MessageSquare,
  Plus,
  Radio,
  Search,
  Shield,
  UserPlus,
  Users,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';
import { ChatThread } from './ChatThread';
import { formatRelativeTime, isSafeMediaUrl } from '../lib/validation';
import type {
  CommunityAnnouncement,
  Conversation,
  Friendship,
  GamingEvent,
  HomeSection,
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

const DISCOVER_CATEGORIES = [
  'All',
  'Gaming',
  'Esports',
  'FPS',
  'MOBA',
  'RPG',
  'Battle Royale',
  'Streaming',
  'Community',
] as const;

export const HomeWorkspace: React.FC<HomeWorkspaceProps> = ({
  currentUser,
  friendships,
  conversations,
  publicGroups,
  recommendedPlayers,
  gamingEvents,
  teamRecruitments,
  communityAnnouncements,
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
  onOpenCreateGroup,
  onOpenJoinGroup,
  onOpenDiscoverCreate,
  onOpenFriendProfile,
  onStartDm,
  onSendFriendRequest,
  onRespondFriendRequest,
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
  onJoinPublicGroup,
}) => {
  const [section, setSection] = useState<HomeSection>('chats');
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [discoverQuery, setDiscoverQuery] = useState('');
  const [discoverCategory, setDiscoverCategory] = useState<string>('All');
  const [discoverNotice, setDiscoverNotice] = useState<string | null>(null);
  const [joiningDiscoverId, setJoiningDiscoverId] = useState<string | null>(null);

  const acceptedFriends = useMemo(
    () => friendships.filter((f) => f.status === 'accepted' && f.peer),
    [friendships]
  );

  const onlineFriends = useMemo(
    () => acceptedFriends.filter((f) => f.peer && f.peer.status !== 'offline'),
    [acceptedFriends]
  );

  const offlineFriends = useMemo(
    () => acceptedFriends.filter((f) => f.peer && f.peer.status === 'offline'),
    [acceptedFriends]
  );

  const recentlyActiveFriends = useMemo(
    () =>
      [...acceptedFriends]
        .sort(
          (a, b) =>
            new Date(b.peer!.last_seen_at).getTime() - new Date(a.peer!.last_seen_at).getTime()
        )
        .slice(0, 8),
    [acceptedFriends]
  );

  const incomingRequests = useMemo(
    () =>
      friendships.filter(
        (f) => f.status === 'pending' && f.addressee_id === currentUser.id && f.peer
      ),
    [friendships, currentUser.id]
  );

  const outgoingRequests = useMemo(
    () =>
      friendships.filter(
        (f) => f.status === 'pending' && f.requester_id === currentUser.id && f.peer
      ),
    [friendships, currentUser.id]
  );

  const q = search.trim().toLowerCase();

  const personalChats = useMemo(
    () =>
      conversations.filter((c) => {
        if (c.type !== 'dm') return false;
        if (!q) return true;
        return (
          (c.peer?.display_name || '').toLowerCase().includes(q) ||
          (c.peer?.username || '').toLowerCase().includes(q)
        );
      }),
    [conversations, q]
  );

  const groupChats = useMemo(
    () =>
      conversations.filter((c) => {
        if (c.type !== 'group') return false;
        if (!q) return true;
        return (
          (c.name || '').toLowerCase().includes(q) ||
          (c.invite_code || '').toLowerCase().includes(q)
        );
      }),
    [conversations, q]
  );

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId]
  );

  const activeChannelId = useMemo(() => {
    if (!activeConversation || activeConversation.type !== 'group') return null;
    const explicit = activeChannelByConv?.[activeConversation.id];
    if (explicit) return explicit;
    return (
      activeConversation.channels?.find((ch) => ch.channel_type !== 'voice')?.id ??
      activeConversation.channels?.[0]?.id ??
      null
    );
  }, [activeConversation, activeChannelByConv]);

  const filteredPublicGroups = useMemo(() => {
    const dq = discoverQuery.trim().toLowerCase();
    return publicGroups.filter((pg) => {
      if (pg.discoverable === false) return false;
      const cat = pg.category || 'Gaming';
      if (discoverCategory !== 'All' && cat !== discoverCategory) return false;
      if (!dq) return true;
      return (
        (pg.name || '').toLowerCase().includes(dq) ||
        (pg.description || '').toLowerCase().includes(dq) ||
        cat.toLowerCase().includes(dq)
      );
    });
  }, [publicGroups, discoverQuery, discoverCategory]);

  const friendshipIds = useMemo(
    () => new Set(friendships.map((f) => f.peer?.id).filter(Boolean)),
    [friendships]
  );

  return (
    <div className="flex h-full w-full overflow-hidden bg-black">
      {/* Left Directory Column */}
      <section
        aria-label="Home Hub"
        className={`w-full lg:w-[400px] xl:w-[430px] shrink-0 flex flex-col border-r border-[#292929] bg-black ${
          activeConversation ? 'hidden lg:flex' : 'flex'
        }`}
      >
        {/* Top Home Header */}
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
                {onlineFriends.length} online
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
                  placeholder="Filter friends, chats, or groups..."
                  className="w-full min-h-[40px] pl-10 pr-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
                />
              </motion.div>
            )}
          </AnimatePresence>

          {/* 4-Section Switcher inside HOME (Chats | Friends | Groups | Discover) */}
          <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-[#111111] border border-[#292929]">
            {(
              [
                { id: 'chats', label: 'Chats' },
                { id: 'friends', label: 'Friends' },
                { id: 'groups', label: 'Groups' },
                { id: 'discover', label: 'Discover' },
              ] as const
            ).map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`min-h-[36px] rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap px-1.5 ${
                    active
                      ? 'bg-white text-black'
                      : 'text-[#B3B3B3] hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 smooth-scroll-y px-3 py-3.5 pb-28 lg:pb-4 space-y-4">
          <AnimatePresence mode="wait">
            {/* SECTION A: FRIENDS */}
            {section === 'friends' && (
              <motion.div
                key="home-friends"
                initial={reducedMotion ? false : { opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, x: 10 }}
                transition={{ duration: reducedMotion ? 0 : 0.16 }}
                className="space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#B3B3B3]">
                    Friends ({acceptedFriends.length})
                  </p>
                  <button
                    type="button"
                    onClick={onOpenAddFriend}
                    className="text-xs font-semibold text-white hover:underline cursor-pointer"
                  >
                    + Search Players
                  </button>
                </div>

                {/* Recently Active Friends Horizontal Strip */}
                {recentlyActiveFriends.length > 0 && (
                  <div>
                    <p className="text-[11px] text-[#777777] mb-2">Recently Active</p>
                    <div className="smooth-scroll-x flex items-center gap-3 pb-1">
                      {recentlyActiveFriends.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => onOpenFriendProfile(f.peer!)}
                          className="flex flex-col items-center gap-1 shrink-0 w-14 cursor-pointer press-scale"
                        >
                          <Avatar
                            src={f.peer!.avatar_url}
                            name={f.peer!.display_name}
                            size="md"
                            status={f.peer!.show_online_status ? f.peer!.status : undefined}
                            showStatus={f.peer!.show_online_status}
                          />
                          <span className="text-[11px] text-white truncate w-full text-center">
                            {f.peer!.display_name}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {incomingRequests.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-white">
                      Friend Requests ({incomingRequests.length})
                    </p>
                    {incomingRequests.map((req) => (
                      <div
                        key={req.id}
                        className="p-3 rounded-2xl bg-[#111111] border border-white/30 flex items-center justify-between gap-2"
                      >
                        <button
                          type="button"
                          onClick={() => req.peer && onOpenFriendProfile(req.peer)}
                          className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                        >
                          <Avatar src={req.peer?.avatar_url} name={req.peer?.display_name || 'Player'} size="sm" />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white truncate">
                              {req.peer?.display_name}
                            </p>
                            <p className="text-[11px] font-mono-tabular text-[#B3B3B3]">
                              {req.peer?.username ? `@${req.peer.username}` : 'Friend request'}
                            </p>
                          </div>
                        </button>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void onRespondFriendRequest(req.id, 'accepted')}
                            className="min-h-[34px] px-2.5 rounded-lg fc-btn-primary text-xs font-bold cursor-pointer"
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            onClick={() => void onRespondFriendRequest(req.id, 'declined')}
                            className="min-h-[34px] px-2.5 rounded-lg bg-[#181818] border border-[#292929] text-[#B3B3B3] hover:text-white text-xs cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Online Friends */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-white">
                    Online ({onlineFriends.length})
                  </p>
                  {onlineFriends.length === 0 ? (
                    <p className="text-xs text-[#777777]">No friends currently online.</p>
                  ) : (
                    onlineFriends
                      .filter(
                        (f) =>
                          !q ||
                          f.peer!.display_name.toLowerCase().includes(q) ||
                          (f.peer!.username || '').toLowerCase().includes(q)
                      )
                      .map((f) => (
                        <div
                          key={f.id}
                          className="p-2.5 rounded-2xl fc-card fc-card-interactive flex items-center justify-between gap-2"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenFriendProfile(f.peer!)}
                            className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <Avatar
                              src={f.peer!.avatar_url}
                              name={f.peer!.display_name}
                              status={f.peer!.status}
                              showStatus
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-white truncate">
                                {f.peer!.display_name}
                              </p>
                              <p className="text-[11px] font-mono-tabular text-[#B3B3B3] truncate">
                                {f.peer!.username ? `@${f.peer!.username} · ` : ''}
                                {f.peer!.status}
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            aria-label={`Chat with ${f.peer!.display_name}`}
                            onClick={() => void onStartDm(f.peer!.id)}
                            className="min-h-[40px] min-w-[40px] rounded-xl bg-[#181818] border border-[#292929] hover:border-white/45 text-white flex items-center justify-center cursor-pointer press-scale"
                          >
                            <MessageSquare className="w-4 h-4 text-white" />
                          </button>
                        </div>
                      ))
                  )}
                </div>

                {/* Offline Friends */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#777777]">
                    Offline ({offlineFriends.length})
                  </p>
                  {offlineFriends
                    .filter(
                      (f) =>
                        !q ||
                        f.peer!.display_name.toLowerCase().includes(q) ||
                        (f.peer!.username || '').toLowerCase().includes(q)
                    )
                    .map((f) => (
                      <div
                        key={f.id}
                        className="p-2.5 rounded-2xl fc-card flex items-center justify-between gap-2 opacity-80"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenFriendProfile(f.peer!)}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <Avatar
                            src={f.peer!.avatar_url}
                            name={f.peer!.display_name}
                            status="offline"
                            showStatus
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-white truncate">
                              {f.peer!.display_name}
                            </p>
                            <p className="text-[11px] font-mono-tabular text-[#777777] truncate">
                              {f.peer!.username ? `@${f.peer!.username}` : 'Offline'}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          aria-label={`Chat with ${f.peer!.display_name}`}
                          onClick={() => void onStartDm(f.peer!.id)}
                          className="min-h-[40px] min-w-[40px] rounded-xl bg-[#181818] border border-[#292929] text-[#B3B3B3] hover:text-white flex items-center justify-center cursor-pointer press-scale"
                        >
                          <MessageSquare className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                </div>

                {outgoingRequests.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-[#292929]">
                    <p className="text-xs text-[#777777]">Sent Requests ({outgoingRequests.length})</p>
                    {outgoingRequests.map((req) => (
                      <div
                        key={req.id}
                        className="p-2.5 rounded-xl bg-[#111111] border border-[#292929] flex items-center justify-between text-xs"
                      >
                        <span className="text-white">{req.peer?.display_name}</span>
                        <span className="text-[#777777]">Pending</span>
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            )}

            {/* SECTION B: PERSONAL CHATS */}
            {section === 'chats' && (
              <motion.div
                key="home-chats"
                initial={reducedMotion ? false : { opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, x: 10 }}
                transition={{ duration: reducedMotion ? 0 : 0.16 }}
                className="space-y-2"
              >
                {personalChats.length === 0 ? (
                  <div className="p-6 text-center fc-card space-y-2">
                    <p className="font-display text-sm font-semibold text-white">
                      No personal chats yet
                    </p>
                    <p className="text-xs text-[#B3B3B3]">
                      Add a friend by username and tap Message to start a private conversation.
                    </p>
                    <button
                      type="button"
                      onClick={onOpenAddFriend}
                      className="mt-2 min-h-[38px] px-4 rounded-xl fc-btn-primary text-xs font-semibold cursor-pointer"
                    >
                      Add Friend
                    </button>
                  </div>
                ) : (
                  personalChats.map((conv) => {
                    const isSelected = conv.id === activeConversationId;
                    const unread = conv.unread_count ?? 0;
                    return (
                      <button
                        key={conv.id}
                        type="button"
                        onClick={() => onSelectConversation(conv.id)}
                        className={`w-full p-3.5 rounded-[20px] border text-left flex items-center gap-3 cursor-pointer press-scale ${
                          isSelected
                            ? redGlowBorders
                              ? 'fc-red-border'
                              : 'bg-[#181818] border-white/50'
                            : 'fc-card fc-card-interactive'
                        }`}
                      >
                        <Avatar
                          src={conv.peer?.avatar_url}
                          name={conv.peer?.display_name || 'Friend'}
                          size="md"
                          status={conv.peer?.show_online_status ? conv.peer?.status : undefined}
                          showStatus={Boolean(conv.peer?.show_online_status)}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-semibold text-white truncate">
                              {conv.peer?.display_name || 'Friend'}
                            </p>
                            <span className="text-[11px] font-mono-tabular text-[#777777] shrink-0">
                              {formatRelativeTime(conv.updated_at)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-0.5">
                            <p className="text-xs text-[#B3B3B3] truncate">
                              {conv.last_message?.deleted_at
                                ? 'Message deleted'
                                : conv.last_message?.content ||
                                  (conv.last_message?.message_type === 'voice'
                                    ? 'Voice message'
                                    : conv.last_message?.attachment_url
                                    ? 'Sent media attachment'
                                    : 'Tap to start chatting')}
                            </p>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {unread > 0 && (
                                <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-white text-black font-mono-tabular text-[11px] font-bold flex items-center justify-center">
                                  {unread}
                                </span>
                              )}
                              <ChevronRight className="w-4 h-4 text-[#777777]" aria-hidden="true" />
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </motion.div>
            )}

            {/* SECTION C: GROUP CHATS */}
            {section === 'groups' && (
              <motion.div
                key="home-groups"
                initial={reducedMotion ? false : { opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, x: 10 }}
                transition={{ duration: reducedMotion ? 0 : 0.16 }}
                className="space-y-3"
              >
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={onOpenCreateGroup}
                    className="min-h-[44px] px-3 rounded-2xl fc-btn-crimson text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Create Group
                  </button>
                  <button
                    type="button"
                    onClick={onOpenJoinGroup}
                    className="min-h-[44px] px-3 rounded-2xl bg-[#111111] hover:bg-[#181818] hover:border-white/40 border border-[#292929] text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer press-scale"
                  >
                    <Compass className="w-4 h-4 text-[#DC2626]" />
                    Join Group
                  </button>
                </div>

                {groupChats.length === 0 ? (
                  <div className="p-6 text-center fc-card space-y-2">
                    <p className="font-display text-sm font-semibold text-white">No groups joined</p>
                    <p className="text-xs text-[#B3B3B3]">
                      Create a gaming squad group or join with an invite code.
                    </p>
                  </div>
                ) : (
                  groupChats.map((grp) => {
                    const onlineMembers = (grp.members ?? []).filter(
                      (m) => m.profile?.status && m.profile.status !== 'offline'
                    ).length;
                    const voiceCount = (voiceByConv[grp.id] ?? []).length;
                    const unread = grp.unread_count ?? 0;

                    return (
                      <div
                        key={grp.id}
                        className={`rounded-2xl overflow-hidden border transition-colors ${
                          grp.id === activeConversationId
                            ? 'bg-[#181818] border-[#DC2626]/70'
                            : 'fc-card fc-card-interactive'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectConversation(grp.id)}
                          className="w-full text-left cursor-pointer"
                        >
                          {isSafeMediaUrl(grp.banner_url) && (
                            <div className="h-14 w-full relative overflow-hidden">
                              <img
                                src={grp.banner_url!}
                                alt={grp.name || 'Group banner'}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover opacity-70"
                              />
                              <div className="absolute inset-0 bg-gradient-to-t from-[#111111] to-transparent" />
                            </div>
                          )}
                          <div className="p-3 flex items-center gap-3">
                            <Avatar
                              src={grp.icon_url}
                              name={grp.name || 'Group'}
                              size="md"
                              ring={voiceCount > 0}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {grp.icon_emoji && (
                                    <span className="text-xs shrink-0" aria-hidden="true">
                                      {grp.icon_emoji}
                                    </span>
                                  )}
                                  <p className="text-sm font-semibold text-white truncate">
                                    {grp.name}
                                  </p>
                                  {grp.is_verified && (
                                    <BadgeCheck
                                      className="w-3.5 h-3.5 text-[#DC2626] shrink-0"
                                      aria-label="Verified community"
                                    />
                                  )}
                                </div>
                                {unread > 0 && (
                                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#DC2626] text-white font-mono-tabular text-[11px] font-bold flex items-center justify-center shrink-0">
                                    {unread}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[#B3B3B3] truncate mt-0.5">
                                {grp.last_message?.content || grp.description || 'Squad group chat'}
                              </p>
                              <div className="mt-1 flex items-center flex-wrap gap-1.5 text-[11px] font-mono-tabular text-[#777777]">
                                <span>{grp.members?.length ?? 1} members</span>
                                <span aria-hidden="true">·</span>
                                <span className="text-[#B3B3B3]">{onlineMembers} online</span>
                                {grp.category && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-[#DC2626]">{grp.category}</span>
                                  </>
                                )}
                                {voiceCount > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-white inline-flex items-center gap-1">
                                      <Radio className="w-3 h-3 text-[#DC2626]" /> {voiceCount} voice
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        </button>
                        <div className="px-3 pb-2.5 flex justify-end">
                          <button
                            type="button"
                            onClick={() => onOpenGroupSettings(grp)}
                            className="text-[11px] text-[#B3B3B3] hover:text-white cursor-pointer"
                          >
                            Invite Members & Settings
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </motion.div>
            )}

            {/* SECTION D: DISCOVER */}
            {section === 'discover' && (
              <motion.div
                key="home-discover"
                initial={reducedMotion ? false : { opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, x: 10 }}
                transition={{ duration: reducedMotion ? 0 : 0.16 }}
                className="space-y-5"
              >
                {/* Discover Actions */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenDiscoverCreate('event')}
                    className="min-h-[38px] px-2 rounded-xl bg-[#111111] border border-[#292929] hover:border-white/45 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    + Event
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenDiscoverCreate('recruitment')}
                    className="min-h-[38px] px-2 rounded-xl bg-[#111111] border border-[#292929] hover:border-white/45 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    + Recruit
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenDiscoverCreate('announcement')}
                    className="min-h-[38px] px-2 rounded-xl bg-[#111111] border border-[#292929] hover:border-white/45 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    + Announce
                  </button>
                </div>

                {/* Popular Communities & Gaming Groups */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-white">Discover Gaming Communities</p>
                    <span className="text-[11px] font-mono-tabular text-[#777777]">
                      {filteredPublicGroups.length} shown
                    </span>
                  </div>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#777777] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={discoverQuery}
                      onChange={(e) => setDiscoverQuery(e.target.value)}
                      placeholder="Search communities or game categories..."
                      className="w-full min-h-[38px] pl-9 pr-3 rounded-xl bg-black border border-[#292929] text-xs text-white placeholder:text-[#777777] focus:outline-none focus:border-[#DC2626]"
                    />
                  </div>

                  <div className="smooth-scroll-x flex items-center gap-1.5 pb-0.5">
                    {DISCOVER_CATEGORIES.map((cat) => {
                      const active = discoverCategory === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setDiscoverCategory(cat)}
                          className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer border transition-colors ${
                            active
                              ? 'bg-[#DC2626] border-[#DC2626] text-white'
                              : 'bg-[#111111] border-[#292929] text-[#B3B3B3] hover:text-white'
                          }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>

                  {discoverNotice && (
                    <div className="p-2.5 rounded-xl bg-[#10B981]/10 border border-[#10B981]/40 text-xs text-[#6EE7B7]">
                      {discoverNotice}
                    </div>
                  )}

                  {filteredPublicGroups.length === 0 ? (
                    <p className="text-xs text-[#777777]">
                      No matching public communities found. Try another category or create one!
                    </p>
                  ) : (
                    filteredPublicGroups.map((pg) => {
                      const isPending = Boolean(pg.has_pending_request);
                      return (
                        <div
                          key={pg.id}
                          className={`p-3 rounded-2xl fc-card space-y-2 ${
                            pg.is_featured ? 'border-[#DC2626]/55' : ''
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Avatar src={pg.icon_url} name={pg.name || 'Group'} size="sm" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {pg.icon_emoji && (
                                    <span className="text-xs shrink-0" aria-hidden="true">
                                      {pg.icon_emoji}
                                    </span>
                                  )}
                                  <p className="text-sm font-semibold text-white truncate">
                                    {pg.name}
                                  </p>
                                  {pg.is_verified && (
                                    <BadgeCheck
                                      className="w-3.5 h-3.5 text-[#DC2626] shrink-0"
                                      aria-label="Verified"
                                    />
                                  )}
                                  {pg.is_featured && (
                                    <Flame
                                      className="w-3.5 h-3.5 text-[#F59E0B] shrink-0"
                                      aria-label="Featured"
                                    />
                                  )}
                                </div>
                                <p className="text-[11px] text-[#B3B3B3] truncate">
                                  {pg.description || 'Public gaming community'}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={isPending || joiningDiscoverId === pg.id}
                              onClick={async () => {
                                setJoiningDiscoverId(pg.id);
                                setDiscoverNotice(null);
                                try {
                                  const res = await onJoinPublicGroup(pg.invite_code || pg.id);
                                  if (res && res.pending) {
                                    setDiscoverNotice(
                                      res.message ||
                                        `Request sent to ${pg.name || 'community'}.`
                                    );
                                  }
                                } finally {
                                  setJoiningDiscoverId(null);
                                }
                              }}
                              className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-60 ${
                                isPending
                                  ? 'bg-[#181818] border border-[#292929] text-[#B3B3B3]'
                                  : pg.require_approval
                                  ? 'bg-[#181818] border border-[#DC2626]/60 text-white hover:bg-[#DC2626]/20'
                                  : 'fc-btn-crimson'
                              }`}
                            >
                              {isPending
                                ? 'Pending'
                                : joiningDiscoverId === pg.id
                                ? '...'
                                : pg.require_approval
                                ? 'Request'
                                : 'Join'}
                            </button>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] font-mono-tabular text-[#777777]">
                            <span className="text-[#DC2626]">{pg.category || 'Gaming'}</span>
                            <span aria-hidden="true">·</span>
                            <span>{pg.member_count ?? pg.members?.length ?? 1} members</span>
                            {typeof pg.online_count === 'number' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-[#B3B3B3]">{pg.online_count} online</span>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Recommended Friends */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-white">Recommended Players</p>
                  {recommendedPlayers.filter((p) => !friendshipIds.has(p.id)).length === 0 ? (
                    <p className="text-xs text-[#777777]">No new player recommendations right now.</p>
                  ) : (
                    recommendedPlayers
                      .filter((p) => !friendshipIds.has(p.id))
                      .slice(0, 5)
                      .map((player) => (
                        <div
                          key={player.id}
                          className="p-2.5 rounded-2xl fc-card flex items-center justify-between gap-2"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenFriendProfile(player)}
                            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                          >
                            <Avatar src={player.avatar_url} name={player.display_name} size="sm" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-white truncate">
                                {player.display_name}
                              </p>
                              <p className="text-[11px] font-mono-tabular text-[#B3B3B3]">
                                {player.username ? `@${player.username}` : player.status}
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => void onSendFriendRequest(player.id)}
                            className="min-h-[34px] px-3 rounded-lg bg-[#181818] border border-[#292929] hover:border-white/45 text-xs font-semibold text-white cursor-pointer"
                          >
                            Add
                          </button>
                        </div>
                      ))
                  )}
                </div>

                {/* Gaming Events */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-white" /> Gaming Events
                  </p>
                  {gamingEvents.length === 0 ? (
                    <p className="text-xs text-[#777777]">No upcoming gaming events posted yet.</p>
                  ) : (
                    gamingEvents.map((ev) => (
                      <div key={ev.id} className="p-3 rounded-2xl fc-card space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-white truncate">{ev.title}</p>
                          <span className="text-[11px] font-mono-tabular text-[#B3B3B3] shrink-0">
                            {ev.game_title}
                          </span>
                        </div>
                        <p className="text-xs text-[#B3B3B3]">{ev.description}</p>
                        <p className="text-[11px] font-mono-tabular text-[#777777]">
                          {new Date(ev.starts_at).toLocaleString()}
                        </p>
                      </div>
                    ))
                  )}
                </div>

                {/* Team Recruitment */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-white" /> Team Recruitment
                  </p>
                  {teamRecruitments.length === 0 ? (
                    <p className="text-xs text-[#777777]">No open team recruitments right now.</p>
                  ) : (
                    teamRecruitments.map((rec) => (
                      <div key={rec.id} className="p-3 rounded-2xl fc-card space-y-1">
                        <p className="text-sm font-semibold text-white">{rec.title}</p>
                        <p className="text-xs text-[#B3B3B3]">
                          {rec.game_title} · Need: {rec.roles_needed}
                        </p>
                        <p className="text-[11px] font-mono-tabular text-[#777777]">
                          {rec.rank_requirement} · {rec.region}
                        </p>
                      </div>
                    ))
                  )}
                </div>

                {/* Community Announcements */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Megaphone className="w-3.5 h-3.5 text-white" /> Community Announcements
                  </p>
                  {communityAnnouncements.length === 0 ? (
                    <p className="text-xs text-[#777777]">No community announcements yet.</p>
                  ) : (
                    communityAnnouncements.map((ann) => (
                      <div key={ann.id} className="p-3 rounded-2xl fc-card space-y-1">
                        <p className="text-sm font-semibold text-white">{ann.title}</p>
                        <p className="text-xs text-[#B3B3B3]">{ann.body}</p>
                      </div>
                    ))
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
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
                  Select a Friend or Group Conversation
                </h2>
                <p className="mt-2.5 text-sm text-[#B3B3B3] leading-relaxed">
                  Connect with friends by <span className="font-mono-tabular text-white">username</span>,
                  exchange media & voice notes, or coordinate inside group voice rooms.
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={onOpenAddFriend}
                    className="min-h-[44px] px-4 rounded-xl bg-[#181818] border border-[#292929] hover:border-white/45 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer press-scale"
                  >
                    <UserPlus className="w-4 h-4 text-white" />
                    Add Friend
                  </button>
                  <button
                    type="button"
                    onClick={onOpenCreateGroup}
                    className="min-h-[44px] px-4 rounded-xl fc-btn-primary text-xs font-semibold flex items-center gap-2 cursor-pointer"
                  >
                    <Users className="w-4 h-4" />
                    Create Group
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
