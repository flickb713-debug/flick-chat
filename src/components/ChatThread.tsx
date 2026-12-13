import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Camera,
  Check,
  CheckCheck,
  Headphones,
  HeadphoneOff,
  Megaphone,
  Mic,
  MicOff,
  Paperclip,
  Pencil,
  PhoneOff,
  Radio,
  Reply,
  Search,
  Send,
  Settings,
  Smile,
  SmilePlus,
  Square,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { isNativeAndroid, pickNativeImageAsFile } from '../lib/capacitorBridge';
import { formatBytes, formatClockTime, formatDuration, isSafeMediaUrl } from '../lib/validation';
import { extractApiErrorMessage } from '../services/flickApi';
import type { Conversation, Message, Profile, VoiceParticipant } from '../types/flick';

const QUICK_REACTIONS = ['🔥', '❤️', '⚡', '🎮', '👑', '😂'];
const COMPOSER_EMOJIS = ['🔥', '🎮', '⚡', '🏆', '❤️', '😂', '💀', '👀', 'GG', '💯'];

interface ChatThreadProps {
  conversation: Conversation;
  currentUser: Profile;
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
  onBack?: () => void;
  onLoadOlder: () => Promise<void>;
  onSendMessage: (params: {
    content: string;
    messageType?: 'text' | 'announcement';
    replyToId?: string | null;
    attachmentFile?: File | null;
    voiceBlob?: { file: File; durationSeconds: number } | null;
  }) => Promise<void>;
  onEditMessage: (messageId: string, newContent: string) => Promise<void>;
  onDeleteMessage: (messageId: string) => Promise<void>;
  onToggleReaction: (messageId: string, emoji: string) => Promise<void>;
  onTypingSignal: () => void;
  onOpenProfile: (profile: Profile) => void;
  onOpenGroupSettings: () => void;
  onJoinVoice: () => Promise<void>;
  onLeaveVoice: () => Promise<void>;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onPreviewMedia: (url: string, alt: string) => void;
}

export const ChatThread: React.FC<ChatThreadProps> = ({
  conversation,
  currentUser,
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
  onBack,
  onLoadOlder,
  onSendMessage,
  onEditMessage,
  onDeleteMessage,
  onToggleReaction,
  onTypingSignal,
  onOpenProfile,
  onOpenGroupSettings,
  onJoinVoice,
  onLeaveVoice,
  onToggleMute,
  onToggleDeafen,
  onPreviewMedia,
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
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [isAnnouncement, setIsAnnouncement] = useState(false);
  const [reactionPickerMsgId, setReactionPickerMsgId] = useState<string | null>(null);

  // Voice Note Recorder
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedVoice, setRecordedVoice] = useState<{ file: File; durationSeconds: number } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const recordSecondsRef = useRef(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const isGroup = conversation.type === 'group';
  const myMember = conversation.members?.find((m) => m.user_id === currentUser.id);
  const isStaff =
    myMember?.role === 'owner' ||
    myMember?.role === 'admin' ||
    myMember?.role === 'moderator';
  const blockedByAnnouncementsOnly = isGroup && conversation.announcements_only && !isStaff;

  const title = isGroup
    ? conversation.name || 'Squad Group'
    : conversation.peer?.display_name || 'Personal Chat';
  const onlineCount = isGroup
    ? (conversation.members ?? []).filter((m) => m.profile?.status && m.profile.status !== 'offline').length
    : 0;
  const subtitle = isGroup
    ? `${conversation.members?.length ?? 1} members · ${onlineCount} online`
    : conversation.peer?.flick_id || '';

  useEffect(() => {
    if (!searchQuery) {
      bottomRef.current?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
    }
  }, [messages.length, conversation.id, reducedMotion, searchQuery]);

  useEffect(() => {
    if (!attachment) {
      setAttachmentPreview(null);
      return;
    }
    const url = URL.createObjectURL(attachment);
    setAttachmentPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [attachment]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.content.toLowerCase().includes(q) ||
        m.sender?.display_name.toLowerCase().includes(q)
    );
  }, [messages, searchQuery]);

  const startVoiceRecording = async () => {
    setSendError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: BlobPart[] = [];
      recordSecondsRef.current = 0;
      setRecordSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recordTimerRef.current) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        const blob = new Blob(chunks, { type: mimeType });
        const ext = mimeType.includes('mp4') ? 'm4a' : 'webm';
        const file = new File([blob], `voice-${Date.now()}.${ext}`, { type: mimeType });
        setRecordedVoice({
          file,
          durationSeconds: Math.max(1, recordSecondsRef.current),
        });
        setRecording(false);
      };

      recorder.start();
      mediaRecorderRef.current = recorder;
      setRecording(true);
      recordTimerRef.current = window.setInterval(() => {
        recordSecondsRef.current += 1;
        setRecordSeconds(recordSecondsRef.current);
      }, 1000);
    } catch {
      setSendError('Microphone permission is required to record voice messages.');
    }
  };

  const stopVoiceRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!draft.trim() && !attachment && !recordedVoice) || sending || blockedByAnnouncementsOnly) return;
    setSending(true);
    setSendError(null);
    try {
      await onSendMessage({
        content: draft,
        messageType: isGroup && isAnnouncement && isStaff ? 'announcement' : 'text',
        replyToId: replyTo?.id ?? null,
        attachmentFile: attachment,
        voiceBlob: recordedVoice,
      });
      setDraft('');
      setReplyTo(null);
      setAttachment(null);
      setRecordedVoice(null);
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

  return (
    <div className="flex flex-col h-full bg-black relative">
      {isGroup && isSafeMediaUrl(conversation.banner_url) && (
        <div className="relative h-20 w-full overflow-hidden border-b border-[#292929] shrink-0">
          <img
            src={conversation.banner_url!}
            alt={`${title} banner`}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-55"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/50 to-transparent" />
        </div>
      )}

      {/* Header */}
      <header className="px-3 sm:px-5 py-3 border-b border-[#292929] bg-[#0A0A0A] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to home"
              className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#111111] border border-[#292929] text-white press-scale cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (!isGroup && conversation.peer) onOpenProfile(conversation.peer);
              else if (isGroup) onOpenGroupSettings();
            }}
            className="flex items-center gap-3 min-w-0 text-left cursor-pointer group"
          >
            <Avatar
              src={isGroup ? conversation.icon_url : conversation.peer?.avatar_url}
              name={title}
              size="md"
              status={isGroup ? undefined : conversation.peer?.status}
              showStatus={!isGroup}
              ring={isGroup && voiceParticipants.length > 0}
            />
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-white truncate group-hover:text-[#B3B3B3] transition-colors">
                {title}
              </h2>
              <p className="text-xs text-[#B3B3B3] font-mono-tabular truncate flex items-center gap-2">
                <span>{subtitle}</span>
                {!isGroup && conversation.peer?.status && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{conversation.peer.status}</span>
                  </>
                )}
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            aria-label="Search messages"
            className={`min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer press-scale ${
              searchOpen
                ? 'bg-white text-black border-white'
                : 'bg-[#111111] text-[#B3B3B3] border-[#292929] hover:text-white'
            }`}
          >
            <Search className="w-4 h-4" />
          </button>

          {isGroup && conversation.voice_room_enabled && (
            <button
              type="button"
              onClick={() => setVoiceOpen((v) => !v)}
              aria-label="Toggle voice room"
              className={`min-h-[42px] px-3 rounded-xl border flex items-center gap-2 text-xs font-semibold transition-colors cursor-pointer press-scale whitespace-nowrap ${
                inVoiceRoom || voiceOpen
                  ? 'bg-white text-black border-white'
                  : 'bg-[#111111] text-white border-[#292929] hover:border-white/45'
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
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-[#111111] border border-[#292929] text-[#B3B3B3] hover:text-white cursor-pointer press-scale"
            >
              <Settings className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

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
                <Users className="w-4 h-4 text-white" />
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
                      {isDeafened ? <HeadphoneOff className="w-3.5 h-3.5" /> : <Headphones className="w-3.5 h-3.5" />}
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
                    className="min-h-[38px] px-4 rounded-xl fc-btn-primary text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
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
                          ? 'bg-[#181818] border-white/60'
                          : 'bg-[#181818] border-[#292929]'
                      }`}
                    >
                      <Avatar
                        src={vp.profile?.avatar_url}
                        name={vp.profile?.display_name || 'Player'}
                        size="xs"
                        ring={speakingNow}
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
      <div className="flex-1 smooth-scroll-y px-3 sm:px-6 py-4 space-y-3">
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
          <div className="py-16 text-center space-y-2">
            <p className="font-display text-base font-semibold text-white">
              {searchQuery ? 'No matching messages' : 'No messages yet'}
            </p>
            <p className="text-xs text-[#B3B3B3]">
              {searchQuery
                ? 'Try a different keyword.'
                : 'Send a text, voice note, photo, or video clip to get started.'}
            </p>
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
            const canDelete = isOwn || (isGroup && isStaff);

            const groupedReactions = (msg.reactions ?? []).reduce<
              Record<string, { count: number; mine: boolean }>
            >((acc, r) => {
              if (!acc[r.emoji]) acc[r.emoji] = { count: 0, mine: false };
              acc[r.emoji].count += 1;
              if (r.user_id === currentUser.id) acc[r.emoji].mine = true;
              return acc;
            }, {});

            const isReadByOther = (msg.reads ?? []).some((r) => r.user_id !== currentUser.id);

            return (
              <motion.div
                key={msg.id}
                ref={(el) => {
                  messageRefs.current[msg.id] = el;
                }}
                initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.16 }}
                className={`flex gap-2.5 group ${isOwn ? 'flex-row-reverse' : 'flex-row'}`}
              >
                {!isOwn && (
                  <button
                    type="button"
                    onClick={() => msg.sender && onOpenProfile(msg.sender)}
                    className="self-end cursor-pointer"
                  >
                    <Avatar
                      src={msg.sender?.avatar_url}
                      name={msg.sender?.display_name || 'Player'}
                      size="sm"
                    />
                  </button>
                )}

                <div
                  className={`max-w-[82%] sm:max-w-[70%] flex flex-col ${
                    isOwn ? 'items-end' : 'items-start'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1 px-1 text-[11px] text-[#777777]">
                    {!isOwn && (
                      <span className="font-semibold text-white">
                        {msg.sender?.display_name || 'Player'}
                      </span>
                    )}
                    {isAnnouncementMsg && (
                      <span className="text-white font-semibold inline-flex items-center gap-1">
                        <Megaphone className="w-3 h-3" />
                        Announcement
                      </span>
                    )}
                    <span className="font-mono-tabular">{formatClockTime(msg.created_at)}</span>
                    {msg.edited_at && !isDeleted && <span>· edited</span>}
                  </div>

                  {msg.reply_to && !isDeleted && (
                    <button
                      type="button"
                      onClick={() => scrollToMessage(msg.reply_to!.id)}
                      className="mb-1 px-3 py-1.5 rounded-xl bg-[#111111] border border-[#292929] text-left text-[11px] text-[#B3B3B3] hover:border-white/40 max-w-full truncate cursor-pointer"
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
                    className={`rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed border ${
                      isAnnouncementMsg
                        ? 'bg-[#181818] border-white/50 text-white'
                        : isOwn
                        ? 'bg-[#181818] border-white/25 text-white'
                        : 'bg-[#111111] border-[#292929] text-white'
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
                              <div className="flex items-center gap-2.5 bg-black border border-[#292929] rounded-xl p-2 min-w-[220px]">
                                <Mic className="w-4 h-4 text-white shrink-0" />
                                <audio
                                  src={msg.attachment_url}
                                  controls
                                  preload="metadata"
                                  className="h-8 w-full"
                                />
                                {msg.duration_seconds && (
                                  <span className="text-[11px] font-mono-tabular text-[#B3B3B3] shrink-0">
                                    {formatDuration(msg.duration_seconds)}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  onPreviewMedia(
                                    msg.attachment_url!,
                                    msg.attachment_name || 'Attachment'
                                  )
                                }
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

                        {isOwn && (
                          <div className="mt-1 flex justify-end items-center gap-1 text-[10px] font-mono-tabular text-[#777777]">
                            {isReadByOther ? (
                              <CheckCheck className="w-3.5 h-3.5 text-white" aria-label="Read" />
                            ) : (
                              <Check className="w-3.5 h-3.5 text-[#777777]" aria-label="Sent" />
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Reactions + Message Action Controls */}
                  {!isDeleted && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {Object.entries(groupedReactions).map(([emoji, info]) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => void onToggleReaction(msg.id, emoji)}
                          className={`px-2 py-0.5 rounded-lg text-xs border flex items-center gap-1 cursor-pointer press-scale ${
                            info.mine
                              ? 'bg-white border-white text-black font-semibold'
                              : 'bg-[#111111] border-[#292929] text-[#B3B3B3] hover:text-white'
                          }`}
                        >
                          <span>{emoji}</span>
                          <span className="font-mono-tabular text-[11px]">{info.count}</span>
                        </button>
                      ))}

                      <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          aria-label="Reply"
                          onClick={() => setReplyTo(msg)}
                          className="p-1.5 rounded-lg text-[#777777] hover:text-white hover:bg-[#181818] cursor-pointer"
                        >
                          <Reply className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="React"
                          onClick={() =>
                            setReactionPickerMsgId((p) => (p === msg.id ? null : msg.id))
                          }
                          className="p-1.5 rounded-lg text-[#777777] hover:text-white hover:bg-[#181818] cursor-pointer"
                        >
                          <SmilePlus className="w-3.5 h-3.5" />
                        </button>
                        {isOwn && msg.content && (
                          <button
                            type="button"
                            aria-label="Edit message"
                            onClick={() => {
                              setEditingMsgId(msg.id);
                              setEditingText(msg.content);
                            }}
                            className="p-1.5 rounded-lg text-[#777777] hover:text-white hover:bg-[#181818] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            aria-label="Delete message"
                            onClick={() => void onDeleteMessage(msg.id)}
                            className="p-1.5 rounded-lg text-[#777777] hover:text-[#FF3333] hover:bg-[#181818] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {reactionPickerMsgId === msg.id && (
                    <div className="mt-1 flex items-center gap-1 p-1.5 rounded-xl bg-[#111111] border border-[#292929]">
                      {QUICK_REACTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => {
                            void onToggleReaction(msg.id, emoji);
                            setReactionPickerMsgId(null);
                          }}
                          className="w-8 h-8 rounded-lg hover:bg-[#181818] flex items-center justify-center text-base cursor-pointer press-scale"
                        >
                          {emoji}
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
              <span className="w-1.5 h-1.5 rounded-full bg-white typing-dot" />
              <span className="w-1.5 h-1.5 rounded-full bg-white typing-dot typing-dot-2" />
              <span className="w-1.5 h-1.5 rounded-full bg-white typing-dot typing-dot-3" />
            </div>
            <span className="text-[#B3B3B3]">
              {typingUsers.join(', ')} {typingUsers.length === 1 ? 'is' : 'are'} typing...
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Composer */}
      <footer className="p-3 sm:p-4 border-t border-[#292929] bg-[#0A0A0A] shrink-0">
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

        {attachment && (
          <div className="mb-2 p-2.5 rounded-xl bg-[#181818] border border-[#292929] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {attachmentPreview && attachment.type.startsWith('image/') && (
                <img
                  src={attachmentPreview}
                  alt={attachment.name}
                  className="w-12 h-12 rounded-lg object-cover"
                />
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium text-white truncate">{attachment.name}</p>
                <p className="text-[11px] text-[#B3B3B3] font-mono-tabular">
                  {formatBytes(attachment.size)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAttachment(null)}
              aria-label="Remove attachment"
              className="p-2 text-[#B3B3B3] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {recordedVoice && (
          <div className="mb-2 p-2.5 rounded-xl bg-[#181818] border border-white/25 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-white">
              <Mic className="w-4 h-4 text-white" />
              <span>Voice message ready · {formatDuration(recordedVoice.durationSeconds)}</span>
            </div>
            <button
              type="button"
              onClick={() => setRecordedVoice(null)}
              className="text-xs text-[#B3B3B3] hover:text-white cursor-pointer"
            >
              Discard
            </button>
          </div>
        )}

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

        {blockedByAnnouncementsOnly ? (
          <div className="min-h-[44px] px-4 rounded-xl bg-[#111111] border border-[#292929] flex items-center justify-center text-xs text-[#B3B3B3]">
            Announcements-only mode is active. Only admins and moderators can post.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex items-center gap-1.5 sm:gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setAttachment(f);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach image or video"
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
                  ? 'bg-white border-white text-black'
                  : 'bg-[#111111] border-[#292929] text-[#B3B3B3] hover:text-white'
              }`}
            >
              <Smile className="w-4 h-4" />
            </button>

            {isGroup && isStaff && (
              <button
                type="button"
                title="Toggle Announcement Message"
                onClick={() => setIsAnnouncement((v) => !v)}
                className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border cursor-pointer press-scale shrink-0 ${
                  isAnnouncement
                    ? 'bg-white border-white text-black'
                    : 'bg-[#111111] border-[#292929] text-[#B3B3B3] hover:text-white'
                }`}
              >
                <Megaphone className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={recording ? stopVoiceRecording : () => void startVoiceRecording()}
              aria-label={recording ? 'Stop recording voice note' : 'Record voice message'}
              className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border cursor-pointer press-scale shrink-0 ${
                recording
                  ? 'bg-[#FF3333] border-[#FF3333] text-white'
                  : 'bg-[#111111] border-[#292929] text-[#B3B3B3] hover:text-white'
              }`}
            >
              {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            <input
              type="text"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                onTypingSignal();
              }}
              placeholder={
                recording
                  ? `Recording voice note (${formatDuration(recordSeconds)})...`
                  : isAnnouncement
                  ? `Post announcement in ${title}...`
                  : `Message ${title}...`
              }
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
            />

            <button
              type="submit"
              disabled={sending || recording || (!draft.trim() && !attachment && !recordedVoice)}
              aria-label="Send message"
              className="min-h-[44px] px-4 rounded-xl fc-btn-primary font-semibold text-sm flex items-center gap-2 disabled:opacity-45 cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">{sending ? 'Sending' : 'Send'}</span>
            </button>
          </form>
        )}
      </footer>
    </div>
  );
};
