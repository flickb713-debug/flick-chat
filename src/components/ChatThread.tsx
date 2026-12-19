import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Camera,
  CheckCheck,
  Copy,
  Download,
  FileText,
  Flag,
  Forward,
  Hash,
  Headphones,
  HeadphoneOff,
  Image as ImageIcon,
  Lock,
  Megaphone,
  Mic,
  MicOff,
  Paperclip,
  Pencil,
  Phone,
  PhoneOff,
  Pin,
  Plus,
  Radio,
  Reply,
  Search,
  Send,
  Settings,
  Shield,
  Smile,
  SmilePlus,
  Square,
  Trash2,
  Users,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { VoiceMessageBubble } from './VoiceMessageBubble';
import { isNativeAndroid, pickNativeImageAsFile } from '../lib/capacitorBridge';
import { formatBytes, formatClockTime, formatDuration, isSafeMediaUrl } from '../lib/validation';
import {
  revokeVoicePreviewUrl,
  startUnifiedVoiceRecording,
  type RecordedVoiceNote,
  type VoiceRecordingController,
} from '../lib/voiceRecorderBridge';
import { extractApiErrorMessage, fetchUserProfile } from '../services/flickApi';
import { callManager } from '../lib/callManager';
import { computeMessageSeenState } from '../lib/readReceipts';
import type {
  Conversation,
  Friendship,
  GroupChannel,
  Message,
  Profile,
  VoiceParticipant,
} from '../types/flick';

const QUICK_REACTIONS = ['🔥', '❤️', '⚡', '🎮', '👑', '😂'];
const COMPOSER_EMOJIS = ['🔥', '🎮', '⚡', '🏆', '❤️', '😂', '💀', '👀', 'GG', '💯'];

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
  channels?: GroupChannel[];
  activeChannelId?: string | null;
  onSelectChannel?: (channelId: string) => void;
  onBack?: () => void;
  onLoadOlder: () => Promise<void>;
  onSendMessage: (params: {
    content: string;
    messageType?: 'text' | 'announcement';
    replyToId?: string | null;
    attachmentFile?: File | null;
    voiceBlob?: { file: File; durationSeconds: number; waveformPeaks?: number[] } | null;
    channelId?: string | null;
  }) => Promise<void>;
  onEditMessage: (messageId: string, newContent: string) => Promise<void>;
  onDeleteMessage: (messageId: string) => Promise<void>;
  onToggleReaction: (messageId: string, emoji: string) => Promise<void>;
  onTogglePinMessage?: (messageId: string) => Promise<void>;
  onForwardMessage?: (message: Message) => void;
  onReportMessage?: (message: Message, reason: string) => Promise<void>;
  onTypingSignal: () => void;
  onOpenProfile: (profile: Profile) => void;
  onOpenGroupSettings: () => void;
  onJoinVoice: () => Promise<void>;
  onLeaveVoice: () => Promise<void>;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onPreviewMedia: (url: string, alt: string) => void;
  isVisible?: boolean;
  onMessagesViewed?: (messageIds: string[]) => void;
}

function channelIcon(ch: GroupChannel) {
  switch (ch.channel_type) {
    case 'announcement':
      return <Megaphone className="w-3.5 h-3.5 shrink-0" />;
    case 'media':
      return <ImageIcon className="w-3.5 h-3.5 shrink-0" />;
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
  channels = [],
  activeChannelId = null,
  onSelectChannel,
  onBack,
  onLoadOlder,
  onSendMessage,
  onEditMessage,
  onDeleteMessage,
  onToggleReaction,
  onTogglePinMessage,
  onForwardMessage,
  onReportMessage,
  onTypingSignal,
  onOpenProfile,
  onOpenGroupSettings,
  onJoinVoice,
  onLeaveVoice,
  onToggleMute,
  onToggleDeafen,
  onPreviewMedia,
  isVisible = true,
  onMessagesViewed,
}) => {
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const [attachmentPreview, setAttachmentPreview] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [pinsOpen, setPinsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [isAnnouncement, setIsAnnouncement] = useState(false);
  const [reactionPickerMsgId, setReactionPickerMsgId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [reportingMsg, setReportingMsg] = useState<Message | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false);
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
  const isStaff =
    myMember?.role === 'owner' ||
    myMember?.role === 'admin' ||
    myMember?.role === 'moderator' ||
    myMember?.role === 'staff';
  const canDeleteOthers =
    myMember?.role === 'owner' ||
    myMember?.role === 'admin' ||
    myMember?.role === 'moderator';
  const canPostAnnouncements = isStaff || Boolean(myMember?.can_post_announcements);

  const groupChannels = isGroup ? channels : [];
  const activeChannel =
    groupChannels.find((c) => c.id === activeChannelId) ??
    groupChannels.find((c) => c.channel_type !== 'voice') ??
    null;

  const isMutedMember = Boolean(
    myMember?.muted_until && new Date(myMember.muted_until).getTime() > Date.now()
  );
  const blockedByAnnouncementsOnly =
    isGroup &&
    ((conversation.announcements_only && !canPostAnnouncements) ||
      (Boolean(activeChannel?.is_readonly) && !canPostAnnouncements));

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

  const title = isGroup
    ? conversation.name || 'Squad Group'
    : effectivePeer?.display_name || effectivePeer?.username || '';
  const onlineCount = isGroup
    ? (conversation.members ?? []).filter(
        (m) => m.profile?.status && m.profile.status !== 'offline'
      ).length
    : 0;
  const subtitle = isGroup
    ? `${conversation.members?.length ?? 1} members · ${onlineCount} online${
        activeChannel ? ` · #${activeChannel.name}` : ''
      }`
    : effectivePeer?.username
    ? `@${effectivePeer.username}`
    : '';

  const pinnedMessages = useMemo(
    () => messages.filter((m) => Boolean(m.pinned_at) && !m.deleted_at),
    [messages]
  );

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
    setAttachmentMenuOpen(false);
    setCallMenuOpen(false);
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
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.content.toLowerCase().includes(q) ||
        m.sender?.display_name.toLowerCase().includes(q) ||
        (m.attachment_name || '').toLowerCase().includes(q)
    );
  }, [messages, searchQuery]);

  // Mark incoming messages as read only when the conversation is visible and
  // each message actually enters the user's viewport.
  useEffect(() => {
    if (!isVisible || !onMessagesViewedRef.current) return;
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return;

    const root = scrollContainerRef.current;
    if (!root) return;

    const pendingIds = new Set<string>();
    let flushTimer: number | null = null;

    const flush = () => {
      flushTimer = null;
      if (pendingIds.size === 0) return;
      if (document.visibilityState !== 'visible') {
        pendingIds.clear();
        return;
      }
      const batch = Array.from(pendingIds);
      pendingIds.clear();
      onMessagesViewedRef.current?.(batch);
    };

    const queueViewed = (msgId: string) => {
      if (document.visibilityState !== 'visible') return;
      pendingIds.add(msgId);
      if (flushTimer === null) {
        flushTimer = window.setTimeout(flush, 100);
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
      { root, threshold: 0.35 }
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
    const initialScanTimer = window.setTimeout(checkVisibleUnread, 150);

    const handleScroll = () => {
      checkVisibleUnread();
    };
    root.addEventListener('scroll', handleScroll, { passive: true });

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        observer.disconnect();
        observeUnreadMessages();
        checkVisibleUnread();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      observer.disconnect();
      root.removeEventListener('scroll', handleScroll);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.clearTimeout(initialScanTimer);
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
      }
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      (!draft.trim() && !attachment && !recordedVoice) ||
      sending ||
      recording ||
      blockedByAnnouncementsOnly ||
      isMutedMember
    ) {
      return;
    }
    setSending(true);
    setSendError(null);
    try {
      await onSendMessage({
        content: draft,
        messageType:
          isGroup &&
          ((isAnnouncement && canPostAnnouncements) ||
            activeChannel?.channel_type === 'announcement')
            ? 'announcement'
            : 'text',
        replyToId: replyTo?.id ?? null,
        attachmentFile: attachment,
        voiceBlob: recordedVoice
          ? {
              file: recordedVoice.file,
              durationSeconds: recordedVoice.durationSeconds,
              waveformPeaks: recordedVoice.peaks,
            }
          : null,
        channelId: activeChannel?.id ?? null,
      });
      setDraft('');
      setReplyTo(null);
      setAttachment(null);
      discardRecordedVoice();
      setIsAnnouncement(false);
      setEmojiOpen(false);
    } catch (err) {
      setSendError(extractApiErrorMessage(err, 'Failed to send message.'));
    } finally {
      setSending(false);
    }
  };

  const handleNativeCamera = async () => {
    try {
      const file = await pickNativeImageAsFile();
      if (file) setAttachment(file);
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

  return (
    <div className="flex flex-col h-full bg-[#050505] relative">
      {isGroup && isSafeMediaUrl(conversation.banner_url) && (
        <div className="relative h-20 w-full overflow-hidden border-b border-[#292929] shrink-0">
          <img
            src={conversation.banner_url!}
            alt={`${title} banner`}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-55"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#050505] via-black/50 to-transparent" />
        </div>
      )}

      {/* Header */}
      <header
        className={`px-3 sm:px-5 py-3 border-b flex items-center justify-between gap-2 sm:gap-3 shrink-0 ${
          isPrivateDm
            ? 'border-white/[0.08] bg-[#0A0A0C]/95 backdrop-blur-md'
            : 'border-[#292929] bg-[#0A0A0A]'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to home"
              className={`${
                isPrivateDm ? 'flex' : 'lg:hidden flex'
              } min-h-[44px] min-w-[44px] items-center justify-center rounded-2xl bg-[#121216] border border-white/[0.08] hover:border-[#DC2626]/50 text-white press-scale cursor-pointer shrink-0`}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (!isGroup && effectivePeer) onOpenProfile(effectivePeer);
              else if (isGroup) onOpenGroupSettings();
            }}
            className="flex items-center gap-3 min-w-0 text-left cursor-pointer group"
          >
            {loadingPeer && !effectivePeer ? (
              <div className="w-11 h-11 rounded-full fc-skeleton border border-white/[0.08] shrink-0" />
            ) : (
              <Avatar
                src={isGroup ? conversation.icon_url : effectivePeer?.avatar_url}
                name={title || 'Player'}
                size="md"
                shape={isPrivateDm ? 'circle' : 'rounded'}
                status={isGroup ? undefined : peerEffectiveStatus}
                showStatus={!isGroup}
                ring={isGroup && voiceParticipants.length > 0}
                decorationId={isGroup ? null : effectivePeer?.equipped_decoration_id}
              />
            )}
            <div className="min-w-0">
              {loadingPeer && !effectivePeer ? (
                <div className="space-y-1.5 py-1">
                  <div className="h-4 w-28 rounded-md fc-skeleton" />
                  <div className="h-3 w-16 rounded-md fc-skeleton" />
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h2 className="font-display text-base sm:text-lg font-bold text-white truncate group-hover:text-[#E51E2A] transition-colors">
                      {title}
                    </h2>
                    {isGroup && conversation.is_verified && (
                      <BadgeCheck
                        aria-label="Verified community"
                        className="w-4 h-4 text-[#FF3333] shrink-0"
                      />
                    )}
                  </div>
                  {isPrivateDm ? (
                    <div className="text-xs font-mono-tabular truncate flex items-center gap-2 text-[#9E9EA8]">
                      {effectivePeer?.username && (
                        <span>@{effectivePeer.username}</span>
                      )}
                      {effectivePeer?.username && (
                        <span className="text-white/20">·</span>
                      )}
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
                            peerEffectiveStatus === 'online' ? 'text-[#10B981] font-medium' : 'text-[#9E9EA8]'
                          }
                        >
                          {peerStatusLabel}
                        </span>
                      </span>
                    </div>
                  ) : (
                    <p className="text-xs text-[#B3B3B3] font-mono-tabular truncate flex items-center gap-2">
                      {subtitle && <span>{subtitle}</span>}
                    </p>
                  )}
                </>
              )}
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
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
              onClick={() => setSearchOpen((v) => !v)}
              aria-label="Search messages"
              className={`min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer press-scale ${
                searchOpen
                  ? 'bg-[#DC2626] text-white border-[#DC2626]'
                  : 'bg-[#111111] text-[#B3B3B3] border-[#292929] hover:text-white'
              }`}
            >
              <Search className="w-4 h-4" />
            </button>
          )}

          {isGroup && (
            <button
              type="button"
              onClick={() => setPinsOpen((v) => !v)}
              aria-label="Pinned messages"
              className={`min-h-[42px] px-2.5 flex items-center justify-center gap-1 rounded-xl border text-xs font-semibold transition-colors cursor-pointer press-scale ${
                pinsOpen
                  ? 'bg-[#DC2626] text-white border-[#DC2626]'
                  : 'bg-[#111111] text-[#B3B3B3] border-[#292929] hover:text-white'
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
              onClick={() => setVoiceOpen((v) => !v)}
              aria-label="Toggle voice room"
              className={`min-h-[42px] px-3 rounded-xl border flex items-center gap-2 text-xs font-semibold transition-colors cursor-pointer press-scale whitespace-nowrap ${
                inVoiceRoom || voiceOpen
                  ? 'bg-[#DC2626] text-white border-[#DC2626]'
                  : 'bg-[#111111] text-white border-[#292929] hover:border-[#DC2626]'
              }`}
            >
              <Radio className="w-4 h-4" />
              <span className="hidden sm:inline">Voice Room</span>
              {voiceParticipants.length > 0 && (
                <span className="font-mono-tabular">{voiceParticipants.length}</span>
              )}
            </button>
          )}

          {isGroup && (
            <button
              type="button"
              onClick={onOpenGroupSettings}
              aria-label="Group info and settings"
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-[#111111] border border-[#292929] text-[#B3B3B3] hover:text-white hover:border-[#DC2626]/60 cursor-pointer press-scale"
            >
              <Settings className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Discord-Style Channel Rail */}
      {isGroup && groupChannels.length > 0 && (
        <nav
          aria-label="Group channels"
          className="px-3 sm:px-5 py-2 bg-[#070708] border-b border-[#292929] flex items-center gap-1.5 smooth-scroll-x shrink-0"
        >
          {groupChannels.map((ch) => {
            const isVoice = ch.channel_type === 'voice';
            const isActive = isVoice
              ? voiceOpen || inVoiceRoom
              : activeChannel?.id === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => {
                  if (isVoice) {
                    setVoiceOpen((v) => !v);
                  } else {
                    onSelectChannel?.(ch.id);
                  }
                }}
                className={`min-h-[36px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors press-scale ${
                  isActive
                    ? 'bg-[#DC2626] border-[#DC2626] text-white'
                    : 'bg-[#111111] border-[#292929] text-[#B3B3B3] hover:text-white hover:border-white/30'
                }`}
              >
                {channelIcon(ch)}
                <span>{ch.name}</span>
                {ch.is_private && !isActive && <Lock className="w-3 h-3 text-[#777777]" />}
              </button>
            );
          })}
        </nav>
      )}

      {/* Search Bar */}
      <AnimatePresence>
        {searchOpen && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: reducedMotion ? 0 : 0.16 }}
            className="px-4 py-2.5 bg-[#0A0A0A] border-b border-[#292929] flex items-center gap-2 shrink-0"
          >
            <Search className="w-4 h-4 text-[#777777] shrink-0" />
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
            className="px-4 py-3 bg-[#111111] border-b border-[#DC2626]/40 max-h-56 smooth-scroll-y space-y-2 shrink-0"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Pin className="w-4 h-4 text-[#FF3333]" />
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
                  className="p-2.5 rounded-xl bg-black border border-[#292929] flex items-center justify-between gap-2"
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
                      className="px-2.5 py-1 rounded-lg bg-[#181818] border border-[#292929] text-[11px] text-[#B3B3B3] hover:text-white cursor-pointer shrink-0"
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

      {/* Group Voice Room Panel */}
      <AnimatePresence>
        {isGroup && voiceOpen && (
          <motion.section
            aria-label="Group Voice Room"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: reducedMotion ? 0 : 0.2 }}
            className="px-4 py-3 bg-[#111111] border-b border-[#292929] shrink-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Users className="w-4 h-4 text-[#FF3333]" />
                <span className="font-display text-sm font-semibold text-white">
                  Group Voice Room
                </span>
                <span className="text-xs text-[#B3B3B3] font-mono-tabular">
                  {voiceParticipants.length} active
                </span>
              </div>

              <div className="flex items-center gap-2">
                {inVoiceRoom ? (
                  <>
                    <button
                      type="button"
                      onClick={onToggleMute}
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 border cursor-pointer press-scale ${
                        isMuted
                          ? 'bg-[#FF3333]/15 text-[#FF3333] border-[#FF3333]/50'
                          : 'bg-[#181818] text-white border-[#292929]'
                      }`}
                    >
                      {isMuted ? (
                        <MicOff className="w-3.5 h-3.5 text-[#FF3333]" />
                      ) : (
                        <Mic className="w-3.5 h-3.5 text-white" />
                      )}
                      {isMuted ? 'Muted' : 'Mic On'}
                    </button>
                    <button
                      type="button"
                      onClick={onToggleDeafen}
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 border cursor-pointer press-scale ${
                        isDeafened
                          ? 'bg-[#FF3333]/15 text-[#FF3333] border-[#FF3333]/50'
                          : 'bg-[#181818] text-white border-[#292929]'
                      }`}
                    >
                      {isDeafened ? (
                        <HeadphoneOff className="w-3.5 h-3.5" />
                      ) : (
                        <Headphones className="w-3.5 h-3.5" />
                      )}
                      {isDeafened ? 'Deafened' : 'Audio'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onLeaveVoice()}
                      className="min-h-[38px] px-3 rounded-xl bg-[#FF3333] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer press-scale"
                    >
                      <PhoneOff className="w-3.5 h-3.5" />
                      Leave
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void onJoinVoice()}
                    className="min-h-[38px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer press-scale"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    Join Voice
                  </button>
                )}
              </div>
            </div>

            {voiceParticipants.length > 0 && (
              <div className="mt-3 flex items-center gap-2.5 smooth-scroll-x pb-1">
                {voiceParticipants.map((vp) => {
                  const speakingNow =
                    vp.user_id === currentUser.id ? isSpeaking : Boolean(vp.is_speaking);
                  return (
                    <div
                      key={vp.user_id}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border shrink-0 transition-colors ${
                        speakingNow
                          ? 'bg-[#181818] border-[#DC2626]'
                          : 'bg-[#181818] border-[#292929]'
                      }`}
                    >
                      <Avatar
                        src={vp.profile?.avatar_url}
                        name={vp.profile?.display_name || 'Player'}
                        size="xs"
                        ring={speakingNow}
                        decorationId={vp.profile?.equipped_decoration_id}
                      />
                      <span className="text-xs font-medium text-white whitespace-nowrap">
                        {vp.profile?.display_name || 'Player'}
                      </span>
                      {vp.is_muted && <MicOff className="w-3 h-3 text-[#FF3333]" />}
                    </div>
                  );
                })}
              </div>
            )}
          </motion.section>
        )}
      </AnimatePresence>

      {/* Scrollable Message History */}
      <div
        ref={scrollContainerRef}
        className="flex-1 smooth-scroll-y px-3 sm:px-6 py-4 space-y-3"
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
                    onClick={() => msg.sender && onOpenProfile(msg.sender)}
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
                  <div className="flex flex-wrap items-center gap-2 mb-1 px-1 text-[11px] text-[#777777]">
                    {!isOwn && (
                      <span className="font-semibold text-white">
                        {msg.sender?.display_name || title || 'Player'}
                      </span>
                    )}
                    {isAnnouncementMsg && (
                      <span className="text-[#FF3333] font-semibold inline-flex items-center gap-1">
                        <Megaphone className="w-3 h-3" />
                        Announcement
                      </span>
                    )}
                    {msg.pinned_at && !isDeleted && (
                      <span className="text-[#FF3333] font-semibold inline-flex items-center gap-1">
                        <Pin className="w-3 h-3" />
                        Pinned
                      </span>
                    )}
                    <span className="font-mono-tabular">{formatClockTime(msg.created_at)}</span>
                    {msg.edited_at && !isDeleted && <span>· edited</span>}
                  </div>

                  {msg.forwarded_from_name && !isDeleted && (
                    <div className="mb-1 px-2 text-[11px] text-[#B3B3B3] flex items-center gap-1">
                      <Forward className="w-3 h-3 text-[#FF3333]" />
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
                        ? 'bg-[#181818] border-[#DC2626]/60 text-white'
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
                              <video
                                src={msg.attachment_url}
                                controls
                                preload="metadata"
                                className="rounded-xl max-h-64 w-full bg-black"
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
                                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-black border border-[#292929] hover:border-[#DC2626]/60 transition-colors min-w-[220px]"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-9 h-9 rounded-lg bg-[#DC2626]/15 border border-[#DC2626]/35 flex items-center justify-center shrink-0">
                                    <FileText className="w-4 h-4 text-[#FF3333]" />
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
                                  referrerPolicy="no-referrer"
                                  className="max-h-64 w-auto object-cover rounded-xl"
                                />
                              </button>
                            )}
                          </div>
                        )}

                        {msg.content && (
                          <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                        )}
                      </>
                    )}
                  </div>

                  {/* Per-message Seen Indicator (directly beneath outgoing bubble, aligned right) */}
                  {isOwn && !isDeleted && seenState.seen && (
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
                  )}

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
                              ? 'bg-[#DC2626] border-[#DC2626] text-white font-semibold'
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

      {/* Inline Report Modal Sheet */}
      {reportingMsg && onReportMessage && (
        <div className="px-4 py-3 bg-[#111111] border-t border-[#DC2626]/50 shrink-0">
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
            <span className="text-xs font-semibold text-[#FF3333] shrink-0">
              Report {reportingMsg.sender?.display_name || 'message'}:
            </span>
            <input
              type="text"
              required
              minLength={4}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Explain the issue for group moderators..."
              className="flex-1 min-h-[38px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-white focus:outline-none focus:border-[#DC2626]"
            />
            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                disabled={submittingReport}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#DC2626] text-white text-xs font-semibold cursor-pointer"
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
              <span className="w-1.5 h-1.5 rounded-full bg-[#FF3333] typing-dot" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#FF3333] typing-dot typing-dot-2" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#FF3333] typing-dot typing-dot-3" />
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
                    <Pin className="w-4 h-4 text-[#FF3333]" />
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
                    className="w-full min-h-[42px] px-3 rounded-xl hover:bg-[#1A1A20] text-xs font-semibold text-[#FF3333] flex items-center gap-2.5 cursor-pointer press-scale transition-colors"
                  >
                    <Flag className="w-4 h-4 text-[#FF3333]" />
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
                    className="w-full min-h-[42px] px-3 rounded-xl hover:bg-[#FF3333]/15 text-xs font-semibold text-[#FF3333] flex items-center gap-2.5 cursor-pointer press-scale transition-colors"
                  >
                    <Trash2 className="w-4 h-4 text-[#FF3333]" />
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
        className={`relative p-3 sm:p-4 border-t shrink-0 pb-[max(5.25rem,calc(4.75rem+env(safe-area-inset-bottom)))] lg:pb-4 ${
          isPrivateDm
            ? 'border-white/[0.08] bg-[#0A0A0C]/95 backdrop-blur-md'
            : 'border-[#292929] bg-[#0A0A0A]'
        }`}
      >
        {sendError && (
          <div className="mb-2 px-3 py-2 rounded-xl bg-[#FF3333]/15 border border-[#FF3333]/50 text-xs text-white flex items-center justify-between">
            <span>{sendError}</span>
            <button type="button" onClick={() => setSendError(null)} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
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

        {/* Attachment Preview Before Sending */}
        {attachment && (
          <div className="mb-2.5 p-2.5 rounded-2xl bg-[#121216] border border-white/[0.08] flex items-center justify-between gap-3">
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
                <div className="w-11 h-11 rounded-xl bg-[#DC2626]/15 border border-[#DC2626]/35 flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4 text-[#FF3333]" />
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium text-white truncate">{attachment.name}</p>
                <p className="text-[11px] text-[#B3B3B3] font-mono-tabular">
                  {isAttachmentVideo ? 'Video · ' : isAttachmentImage ? 'Image · ' : ''}
                  {formatBytes(attachment.size)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAttachment(null)}
              aria-label="Remove attachment"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[#B3B3B3] hover:text-white hover:bg-[#1C1C22] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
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
              className="min-h-[44px] min-w-[44px] rounded-2xl bg-[#1A1214] border border-[#DC2626]/35 hover:border-[#DC2626] text-[#FF3333] flex items-center justify-center cursor-pointer press-scale shrink-0"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Private DM Attachment Menu Popup (+ button) */}
        <AnimatePresence>
          {isPrivateDm && attachmentMenuOpen && (
            <motion.div
              key="dm-attachment-menu"
              role="dialog"
              aria-label="Attachment menu"
              initial={reducedMotion ? false : { opacity: 0, y: 10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: reducedMotion ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="mb-2.5 w-48 rounded-2xl bg-[#111114]/95 backdrop-blur-xl border border-white/[0.08] shadow-2xl p-1.5 space-y-1"
            >
              <button
                type="button"
                onClick={() => {
                  setAttachmentMenuOpen(false);
                  imageInputRef.current?.click();
                }}
                className="w-full min-h-[42px] px-3 rounded-xl hover:bg-[#1A1A20] text-xs font-semibold text-white flex items-center gap-2.5 cursor-pointer press-scale transition-colors"
              >
                <span className="w-7 h-7 rounded-lg bg-[#DC2626]/15 border border-[#DC2626]/35 flex items-center justify-center text-[#DC2626]">
                  <ImageIcon className="w-4 h-4" />
                </span>
                <span>Image</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAttachmentMenuOpen(false);
                  videoInputRef.current?.click();
                }}
                className="w-full min-h-[42px] px-3 rounded-xl hover:bg-[#1A1A20] text-xs font-semibold text-white flex items-center gap-2.5 cursor-pointer press-scale transition-colors"
              >
                <span className="w-7 h-7 rounded-lg bg-[#DC2626]/15 border border-[#DC2626]/35 flex items-center justify-center text-[#DC2626]">
                  <Video className="w-4 h-4" />
                </span>
                <span>Video</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {emojiOpen && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              className="mb-2 flex items-center gap-1.5 p-2 rounded-xl bg-[#181818] border border-[#292929] smooth-scroll-x"
            >
              {COMPOSER_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setDraft((prev) => `${prev}${em}`)}
                  className="px-2.5 py-1.5 rounded-lg hover:bg-[#292929] text-sm cursor-pointer press-scale shrink-0"
                >
                  {em}
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        {isMutedMember ? (
          <div className="min-h-[44px] px-4 rounded-xl bg-[#FF3333]/10 border border-[#FF3333]/40 flex items-center justify-center gap-2 text-xs text-[#FF3333]">
            <Shield className="w-4 h-4 shrink-0" />
            <span>
              You are muted until {new Date(myMember!.muted_until!).toLocaleString()}
              {myMember?.muted_reason ? ` · ${myMember.muted_reason}` : ''}
            </span>
          </div>
        ) : blockedByAnnouncementsOnly ? (
          <div className="min-h-[44px] px-4 rounded-xl bg-[#111111] border border-[#292929] flex items-center justify-center text-xs text-[#B3B3B3]">
            {activeChannel?.is_readonly
              ? `#${activeChannel.name} is read-only. Only group staff can post here.`
              : 'Announcements-only mode is active. Only staff can post.'}
          </div>
        ) : isPrivateDm ? (
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              aria-label="Choose image attachment"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setSendError(null);
                  setAttachment(f);
                }
                e.target.value = '';
              }}
            />
            <input
              ref={videoInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime"
              aria-label="Choose video attachment"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setSendError(null);
                  setAttachment(f);
                }
                e.target.value = '';
              }}
            />

            {recording ? (
              <div className="flex-1 min-h-[44px] px-3 py-1.5 rounded-full bg-[#150E10] border border-[#DC2626]/65 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void cancelVoiceRecording()}
                  aria-label="Cancel voice recording"
                  className="min-h-[36px] min-w-[36px] rounded-full bg-black/60 border border-white/15 text-[#A1A1AA] hover:text-white flex items-center justify-center cursor-pointer press-scale shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="w-2 h-2 rounded-full bg-[#DC2626] animate-pulse" />
                  <span className="text-xs font-mono-tabular font-semibold text-white">
                    {formatDuration(recordSeconds)}
                  </span>
                </div>

                <div className="flex-1 h-6 flex items-center gap-[3px] px-1 overflow-hidden">
                  {recordingBars.map((level, idx) => (
                    <span
                      key={idx}
                      style={{ height: `${Math.round(Math.max(18, level * 100))}%` }}
                      className="flex-1 rounded-full bg-[#DC2626] transition-[height] duration-75"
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
                <button
                  type="button"
                  onClick={() => {
                    setCallMenuOpen(false);
                    setAttachmentMenuOpen((v) => !v);
                  }}
                  aria-label="Open attachment menu"
                  aria-expanded={attachmentMenuOpen}
                  className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full border cursor-pointer press-scale shrink-0 transition-colors ${
                    attachmentMenuOpen
                      ? 'bg-[#DC2626] border-[#DC2626] text-white'
                      : 'bg-[#121216] border-white/[0.08] text-white hover:border-[#DC2626]/60'
                  }`}
                >
                  <Plus className="w-5 h-5" />
                </button>

                <input
                  type="text"
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    onTypingSignal();
                  }}
                  placeholder={recordedVoice ? 'Add a caption or send voice...' : 'Your message...'}
                  className="flex-1 min-h-[44px] px-4 rounded-full bg-[#101014] border border-white/[0.12] text-sm text-white placeholder:text-[#71717A] focus:outline-none focus:border-white/40"
                />

                <button
                  type="button"
                  onClick={() => void startVoiceRecording()}
                  aria-label="Record voice message"
                  title="Record voice message"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-[#121216] border border-white/[0.08] text-white hover:border-[#DC2626]/60 hover:text-[#DC2626] cursor-pointer press-scale shrink-0 transition-colors"
                >
                  <Mic className="w-4 h-4" />
                </button>

                <button
                  type="submit"
                  disabled={sending || recording || (!draft.trim() && !attachment && !recordedVoice)}
                  aria-label="Send message"
                  className="min-h-[44px] min-w-[44px] rounded-full bg-[#DC2626] hover:bg-[#EF4444] text-white flex items-center justify-center disabled:opacity-45 cursor-pointer shrink-0 press-scale transition-colors"
                >
                  <ArrowRight className="w-5 h-5" />
                </button>
              </>
            )}
          </form>
        ) : (
          <form onSubmit={handleSubmit} className="flex items-center gap-1.5 sm:gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,.pdf,.txt,.csv,.md,.json,.zip,.doc,.docx,.xls,.xlsx,.pptx"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setAttachment(f);
                e.target.value = '';
              }}
            />

            {recording ? (
              <div className="flex-1 min-h-[44px] px-3 py-1.5 rounded-xl bg-[#150E10] border border-[#DC2626]/65 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void cancelVoiceRecording()}
                  aria-label="Cancel voice recording"
                  className="min-h-[36px] min-w-[36px] rounded-xl bg-black/60 border border-white/15 text-[#A1A1AA] hover:text-white flex items-center justify-center cursor-pointer press-scale shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="w-2 h-2 rounded-full bg-[#DC2626] animate-pulse" />
                  <span className="text-xs font-mono-tabular font-semibold text-white">
                    {formatDuration(recordSeconds)}
                  </span>
                </div>

                <div className="flex-1 h-6 flex items-center gap-[3px] px-1 overflow-hidden">
                  {recordingBars.map((level, idx) => (
                    <span
                      key={idx}
                      style={{ height: `${Math.round(Math.max(18, level * 100))}%` }}
                      className="flex-1 rounded-full bg-[#DC2626] transition-[height] duration-75"
                    />
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => void stopVoiceRecording()}
                  aria-label="Stop recording voice note"
                  className="min-h-[36px] px-3 rounded-xl bg-white text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer press-scale shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Done</span>
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Attach media or file"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#111111] border border-[#292929] text-[#B3B3B3] hover:text-white cursor-pointer press-scale shrink-0"
                >
                  <Paperclip className="w-4 h-4" />
                </button>

                {isNativeAndroid() && (
                  <button
                    type="button"
                    onClick={() => void handleNativeCamera()}
                    aria-label="Android Camera or Gallery"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#111111] border border-[#292929] text-white cursor-pointer press-scale shrink-0"
                  >
                    <Camera className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setEmojiOpen((v) => !v)}
                  aria-label="Insert emoji"
                  className={`min-h-[44px] min-w-[44px] hidden sm:flex items-center justify-center rounded-xl border cursor-pointer press-scale shrink-0 ${
                    emojiOpen
                      ? 'bg-[#DC2626] border-[#DC2626] text-white'
                      : 'bg-[#111111] border-[#292929] text-[#B3B3B3] hover:text-white'
                  }`}
                >
                  <Smile className="w-4 h-4" />
                </button>

                {isGroup && canPostAnnouncements && (
                  <button
                    type="button"
                    title="Toggle Announcement Message"
                    onClick={() => setIsAnnouncement((v) => !v)}
                    className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border cursor-pointer press-scale shrink-0 ${
                      isAnnouncement
                        ? 'bg-[#DC2626] border-[#DC2626] text-white'
                        : 'bg-[#111111] border-[#292929] text-[#B3B3B3] hover:text-white'
                    }`}
                  >
                    <Megaphone className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void startVoiceRecording()}
                  aria-label="Record voice message"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#111111] border border-[#292929] text-[#B3B3B3] hover:text-white hover:border-[#DC2626]/60 cursor-pointer press-scale shrink-0"
                >
                  <Mic className="w-4 h-4" />
                </button>

                <input
                  type="text"
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    onTypingSignal();
                  }}
                  placeholder={
                    recordedVoice
                      ? 'Add a caption or send voice...'
                      : isAnnouncement
                      ? `Post announcement in ${activeChannel ? `#${activeChannel.name}` : title}...`
                      : `Message ${activeChannel ? `#${activeChannel.name}` : title}...`
                  }
                  className="flex-1 min-h-[44px] px-4 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white/40"
                />

                <button
                  type="submit"
                  disabled={sending || recording || (!draft.trim() && !attachment && !recordedVoice)}
                  aria-label="Send message"
                  className="min-h-[44px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white font-semibold text-sm flex items-center gap-2 disabled:opacity-45 cursor-pointer shrink-0 press-scale"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">{sending ? 'Sending' : 'Send'}</span>
                </button>
              </>
            )}
          </form>
        )}
      </footer>
    </div>
  );
};
