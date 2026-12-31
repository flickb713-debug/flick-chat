import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  HeadphoneOff,
  Headphones,
  MessageSquare,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  RefreshCw,
  UserPlus,
  Volume2,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { LoadingSpinner } from './LoadingSpinner';
import { canSupportScreenShare } from '../lib/callManager';
import { dedupeByKey } from '../lib/dedupe';
import * as api from '../services/flickApi';
import { isSafeMediaUrl } from '../lib/validation';
import type {
  CommunitySoundboardItem,
  GroupChannel,
  Profile,
  SpeechAlertsConfig,
  VoiceParticipant,
} from '../types/flick';

interface VoiceRoomViewProps {
  groupId?: string;
  activatedBoostLevel?: number;
  voiceBitrateKbps?: number;
  hdStreaming?: boolean;
  channel: GroupChannel;
  groupName: string;
  currentUser: Profile;
  participants: VoiceParticipant[];
  isJoined: boolean;
  isJoining?: boolean;
  isMuted: boolean;
  isDeafened: boolean;
  isSpeaking: boolean;
  isScreenSharing?: boolean;
  localScreenStream?: MediaStream | null;
  remoteScreenShare?: { userId: string; userName: string; stream: MediaStream } | null;
  peerConnectionStates?: Record<string, 'connecting' | 'connected'>;
  error?: string | null;
  canInvite?: boolean;
  speechAlertsConfig?: SpeechAlertsConfig | null;
  userSpeechAlertsEnabled?: boolean;
  onToggleSpeechAlertsOptOut?: (enabled: boolean) => Promise<void> | void;
  onBack: () => void;
  onJoinVoice: () => Promise<void> | void;
  onLeaveVoice: () => Promise<void> | void;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onToggleScreenShare: () => Promise<void> | void;
  onOpenChannelChat: () => void;
  onOpenInvite: () => void;
  onDismissError?: () => void;
}

export const VoiceRoomView: React.FC<VoiceRoomViewProps> = ({
  groupId,
  activatedBoostLevel = 0,
  voiceBitrateKbps = 64,
  hdStreaming = false,
  channel,
  groupName,
  currentUser,
  participants,
  isJoined,
  isJoining = false,
  isMuted,
  isDeafened,
  isSpeaking,
  isScreenSharing = false,
  localScreenStream = null,
  remoteScreenShare = null,
  peerConnectionStates = {},
  error = null,
  canInvite = true,
  speechAlertsConfig = null,
  userSpeechAlertsEnabled = true,
  onToggleSpeechAlertsOptOut,
  onBack,
  onJoinVoice,
  onLeaveVoice,
  onToggleMute,
  onToggleDeafen,
  onToggleScreenShare,
  onOpenChannelChat,
  onOpenInvite,
  onDismissError,
}) => {
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [togglingShare, setTogglingShare] = useState(false);
  const [soundboardClips, setSoundboardClips] = useState<CommunitySoundboardItem[]>([]);
  const [playingSoundId, setPlayingSoundId] = useState<string | null>(null);
  const soundAudioRef = useRef<HTMLAudioElement | null>(null);
  const [speechAlertNotice, setSpeechAlertNotice] = useState<{
    speakers: string[];
    seconds: number;
  } | null>(null);
  const continuousSpeakStartRef = useRef<number | null>(null);
  const lastAlertSentAtRef = useRef<number>(0);

  useEffect(() => {
    if (!groupId || !isJoined) {
      setSoundboardClips([]);
      return;
    }
    let cancelled = false;
    void api
      .fetchCommunitySoundboard(groupId)
      .then((res) => {
        if (!cancelled) setSoundboardClips(res.sounds ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [groupId, isJoined]);

  const handlePlaySoundClip = (clip: CommunitySoundboardItem) => {
    if (isDeafened || !isSafeMediaUrl(clip.audio_url)) return;
    try {
      soundAudioRef.current?.pause();
      const el = new Audio(clip.audio_url);
      el.volume = Math.max(0.1, Math.min(1, clip.volume ?? 0.85));
      el.onended = () => setPlayingSoundId(null);
      soundAudioRef.current = el;
      setPlayingSoundId(clip.id);
      void el.play().catch(() => setPlayingSoundId(null));
    } catch {
      setPlayingSoundId(null);
    }
  };

  const activeScreenStream = localScreenStream || remoteScreenShare?.stream || null;
  const activePresenterName = localScreenStream
    ? `${currentUser.display_name} (You)`
    : remoteScreenShare?.userName || 'Participant';

  useEffect(() => {
    const el = screenVideoRef.current;
    if (!el) return;
    if (!activeScreenStream) {
      el.srcObject = null;
      return;
    }
    if (el.srcObject !== activeScreenStream) {
      el.srcObject = activeScreenStream;
    }
    void el.play().catch(() => {});
  }, [activeScreenStream]);

  // Privacy-safe Speech Activity Alerts: driven strictly by active Voice Room speaking state
  // (never records audio or opens background mic outside Voice Room).
  useEffect(() => {
    const alertsActive =
      isJoined &&
      Boolean(speechAlertsConfig?.enabled) &&
      userSpeechAlertsEnabled !== false;
    if (!alertsActive) {
      continuousSpeakStartRef.current = null;
      setSpeechAlertNotice(null);
      return;
    }

    const thresholdSec = Math.max(
      5,
      Math.min(300, Number(speechAlertsConfig?.threshold_seconds ?? 20))
    );

    const checkSpeaking = () => {
      const activeSpeakers = participants
        .filter((p) => {
          const isSelf = p.user_id === currentUser.id;
          return isSelf ? isSpeaking && !isMuted : Boolean(p.is_speaking && !p.is_muted);
        })
        .map((p) => p.profile?.display_name || (p.user_id === currentUser.id ? currentUser.display_name : 'Member'));

      if (activeSpeakers.length === 0) {
        continuousSpeakStartRef.current = null;
        return;
      }

      const now = Date.now();
      if (continuousSpeakStartRef.current === null) {
        continuousSpeakStartRef.current = now;
        return;
      }

      const elapsedSec = Math.floor((now - continuousSpeakStartRef.current) / 1000);
      if (elapsedSec >= thresholdSec && now - lastAlertSentAtRef.current >= 30_000) {
        lastAlertSentAtRef.current = now;
        if (speechAlertsConfig?.notify_in_app !== false) {
          setSpeechAlertNotice({ speakers: activeSpeakers, seconds: elapsedSec });
        }
        if (speechAlertsConfig?.notify_sound && typeof window !== 'undefined') {
          try {
            const Ctx =
              window.AudioContext ||
              (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (Ctx) {
              const ctx = new Ctx();
              const osc = ctx.createOscillator();
              const gain = ctx.createGain();
              osc.type = 'sine';
              osc.frequency.setValueAtTime(660, ctx.currentTime);
              osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
              gain.gain.setValueAtTime(0.06, ctx.currentTime);
              gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
              osc.connect(gain);
              gain.connect(ctx.destination);
              osc.start();
              osc.stop(ctx.currentTime + 0.26);
              window.setTimeout(() => void ctx.close().catch(() => {}), 350);
            }
          } catch {
            // Ignore autoplay AudioContext restrictions
          }
        }
      }
    };

    checkSpeaking();
    const timer = window.setInterval(checkSpeaking, 1000);
    return () => window.clearInterval(timer);
  }, [
    isJoined,
    speechAlertsConfig?.enabled,
    speechAlertsConfig?.threshold_seconds,
    speechAlertsConfig?.notify_in_app,
    speechAlertsConfig?.notify_sound,
    userSpeechAlertsEnabled,
    participants,
    currentUser.id,
    currentUser.display_name,
    isSpeaking,
    isMuted,
  ]);

  const handleLeave = async () => {
    if (leaving) return;
    setLeaving(true);
    try {
      await onLeaveVoice();
    } finally {
      setLeaving(false);
    }
  };

  const handleShareClick = async () => {
    if (togglingShare || !isJoined) return;
    setTogglingShare(true);
    try {
      await onToggleScreenShare();
    } finally {
      setTogglingShare(false);
    }
  };

  const displayParticipants = dedupeByKey(participants, (p) => p.user_id);

  return (
    <div className="h-full w-full flex flex-col bg-[#050505] light:bg-[#F5F5F7] text-white light:text-[#0A0A0A] overflow-hidden">
      {/* Header: Back | Channel Name | Screen Share + Invite */}
      <header className="px-4 py-3.5 border-b border-white/10 bg-[#0A0A0A] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to server channels"
            className="w-10 h-10 rounded-[14px] bg-[#151515] border border-[#303030] flex items-center justify-center text-white hover:border-white/40 cursor-pointer shrink-0 press-scale"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="w-9 h-9 rounded-[12px] bg-[#151515] border border-[#303030] flex items-center justify-center shrink-0">
            <Volume2 className="w-4 h-4 text-white" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#9A9AA6] truncate">
                {groupName} · Voice Room
              </p>
              <span className="px-1.5 py-0.5 rounded-md bg-white/10 text-[9px] font-mono font-bold text-white">
                {voiceBitrateKbps} kbps
              </span>
              {hdStreaming && (
                <span className="px-1.5 py-0.5 rounded-md bg-white text-black text-[9px] font-mono font-bold">
                  HD 1080p
                </span>
              )}
              {activatedBoostLevel > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-white/10 text-[9px] font-semibold text-white">
                  Boost Lv.{activatedBoostLevel}
                </span>
              )}
            </div>
            <h1 className="text-sm sm:text-base font-bold text-white truncate">
              {channel.name}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isJoined && (
            <button
              type="button"
              disabled={togglingShare || (!isScreenSharing && !canSupportScreenShare())}
              onClick={() => void handleShareClick()}
              title={
                !canSupportScreenShare()
                  ? 'Screen sharing unsupported on this browser'
                  : isScreenSharing
                  ? 'Stop Screen Share'
                  : 'Share Screen'
              }
              aria-label={isScreenSharing ? 'Stop sharing screen' : 'Share screen'}
              className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 press-scale ${
                isScreenSharing
                  ? 'bg-white text-black border-white'
                  : 'bg-[#151515] text-white border-[#303030] hover:border-white/40'
              }`}
            >
              {togglingShare ? (
                <LoadingSpinner size="xs" inverted={isScreenSharing} />
              ) : isScreenSharing ? (
                <MonitorOff className="w-3.5 h-3.5" />
              ) : (
                <MonitorUp className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {isScreenSharing ? 'Stop Share' : 'Share Screen'}
              </span>
            </button>
          )}

          {canInvite && (
            <button
              type="button"
              onClick={onOpenInvite}
              aria-label="Invite friends to voice channel"
              className="min-h-[38px] px-3 rounded-xl bg-[#151515] border border-[#303030] hover:border-white/40 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer press-scale"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Invite</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
        {speechAlertNotice && (
          <div
            role="status"
            className="max-w-3xl mx-auto p-3.5 rounded-[18px] bg-[#141418] light:bg-white border border-amber-400/45 light:border-amber-600/40 text-xs text-white light:text-zinc-900 flex flex-wrap items-center justify-between gap-2.5"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Volume2 className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="truncate">
                Sustained speech activity ({speechAlertNotice.seconds}s):{' '}
                <strong>{speechAlertNotice.speakers.join(', ')}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onToggleSpeechAlertsOptOut && (
                <button
                  type="button"
                  onClick={() => {
                    setSpeechAlertNotice(null);
                    void onToggleSpeechAlertsOptOut(false);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white/10 light:bg-zinc-200 hover:bg-white/20 text-[11px] font-semibold cursor-pointer"
                >
                  Mute Alerts for Me
                </button>
              )}
              <button
                type="button"
                onClick={() => setSpeechAlertNotice(null)}
                aria-label="Dismiss speech alert"
                className="opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="max-w-3xl mx-auto p-3.5 rounded-[18px] bg-[#161214] border border-[#DC2626]/45 text-xs text-white flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
            <span className="flex-1 leading-relaxed">{error}</span>
            {!isJoined && (
              <button
                type="button"
                onClick={() => void onJoinVoice()}
                className="px-2.5 py-1 rounded-lg bg-white text-black font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            )}
            {onDismissError && (
              <button
                type="button"
                onClick={onDismissError}
                aria-label="Dismiss voice error"
                className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {/* Active Screen Share Stage */}
        {activeScreenStream && (
          <section className="max-w-4xl mx-auto rounded-[24px] bg-[#0B0B0E] border border-white/15 overflow-hidden shadow-2xl">
            <div className="px-4 py-2.5 border-b border-white/10 bg-[#121216] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#DC2626] animate-pulse" />
                <span className="text-xs font-semibold text-white">
                  {activePresenterName} is sharing screen
                </span>
              </div>
              {localScreenStream && (
                <button
                  type="button"
                  disabled={togglingShare}
                  onClick={() => void handleShareClick()}
                  className="min-h-[30px] px-3 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11px] font-bold cursor-pointer"
                >
                  Stop Share
                </button>
              )}
            </div>
            <div className="aspect-video max-h-[420px] w-full bg-black flex items-center justify-center">
              <video
                ref={screenVideoRef}
                autoPlay
                playsInline
                muted={Boolean(localScreenStream)}
                className="w-full h-full object-contain"
              />
            </div>
          </section>
        )}

        {/* Pre-join preview card (NEVER triggers microphone permission on preview) */}
        {!isJoined && (
          <section className="max-w-xl mx-auto rounded-[24px] bg-[#111114] border border-white/12 p-6 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#18181D] border border-white/15 flex items-center justify-center">
              <Volume2 className="w-6 h-6 text-white" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-white">{channel.name}</h2>
              <p className="text-xs text-[#A1A1AA]">
                {displayParticipants.length === 0
                  ? 'No one is currently in this voice room.'
                  : `${displayParticipants.length} member${displayParticipants.length === 1 ? '' : 's'} connected`}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={isJoining}
                onClick={() => void onJoinVoice()}
                className="min-h-[46px] px-6 rounded-2xl bg-white hover:bg-[#E5E5E5] text-black font-display font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 press-scale shadow-[0_8px_24px_rgba(255,255,255,0.12)]"
              >
                {isJoining ? <LoadingSpinner size="xs" inverted /> : <Volume2 className="w-4 h-4" />}
                <span>{isJoining ? 'Connecting Audio...' : 'Join VC'}</span>
              </button>
              <button
                type="button"
                onClick={onOpenChannelChat}
                className="min-h-[46px] px-4 rounded-2xl bg-[#18181D] border border-white/15 hover:border-white/35 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer press-scale"
              >
                <MessageSquare className="w-4 h-4" />
                <span>Open Channel Chat</span>
              </button>
            </div>
          </section>
        )}

        {/* Participant Cards Grid */}
        <section className="max-w-4xl mx-auto">
          <div className="flex items-center justify-between mb-3 px-1">
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#9A9AA6]">
              Connected Participants ({displayParticipants.length})
            </h2>
            {isJoined && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Voice Connected
              </span>
            )}
          </div>

          {displayParticipants.length === 0 ? (
            <div className="py-10 rounded-[22px] bg-[#111114]/60 border border-white/10 text-center text-xs text-[#8E8E93]">
              Waiting for participants to join {channel.name}...
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {displayParticipants.map((p) => {
                const isSelf = p.user_id === currentUser.id;
                const speakingNow = isSelf ? isSpeaking && !isMuted : p.is_speaking;
                const mutedNow = isSelf ? isMuted : p.is_muted;
                const deafenedNow = isSelf ? isDeafened : p.is_deafened;
                const peerState = isSelf
                  ? isJoined
                    ? 'connected'
                    : 'connecting'
                  : peerConnectionStates[p.user_id] ?? 'connected';
                const sharingNow = isSelf
                  ? isScreenSharing
                  : remoteScreenShare?.userId === p.user_id || Boolean(p.is_screen_sharing);

                return (
                  <div
                    key={p.user_id}
                    className={`rounded-[22px] p-4 bg-[#111114] border flex flex-col items-center text-center gap-2.5 transition-all ${
                      speakingNow
                        ? 'border-white shadow-[0_0_0_1px_rgba(255,255,255,0.6),0_12px_28px_rgba(255,255,255,0.08)]'
                        : 'border-white/12'
                    }`}
                  >
                    <div className="relative">
                      <Avatar
                        src={p.profile?.avatar_url ?? (isSelf ? currentUser.avatar_url : null)}
                        name={p.profile?.display_name || (isSelf ? currentUser.display_name : 'Member')}
                        size="lg"
                        ring={speakingNow}
                        decorationId={p.profile?.equipped_decoration_id}
                      />
                      {mutedNow && (
                        <span
                          title="Muted"
                          className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#1C1C22] border border-white/25 flex items-center justify-center"
                        >
                          <MicOff className="w-3 h-3 text-[#DC2626]" />
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 w-full">
                      <p className="text-xs font-bold text-white truncate">
                        {p.profile?.display_name || (isSelf ? currentUser.display_name : 'Member')}
                        {isSelf ? ' (You)' : ''}
                      </p>
                      <p className="text-[10px] text-[#9E9EA8] mt-0.5">
                        {sharingNow
                          ? 'Sharing Screen'
                          : deafenedNow
                          ? 'Deafened'
                          : speakingNow
                          ? 'Speaking'
                          : peerState === 'connecting'
                          ? 'Connecting...'
                          : 'Connected'}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Quick Soundboard Tray when Joined & Clips Exist */}
        {isJoined && soundboardClips.length > 0 && (
          <section className="max-w-4xl mx-auto rounded-[20px] bg-[#111114] border border-white/12 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#9A9AA6]">
                Server Soundboard
              </span>
              <span className="text-[10px] font-mono text-[#7E7E88]">
                {soundboardClips.length} clips
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {soundboardClips.map((clip) => (
                <button
                  key={clip.id}
                  type="button"
                  disabled={isDeafened}
                  onClick={() => handlePlaySoundClip(clip)}
                  className={`min-h-[36px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 press-scale ${
                    playingSoundId === clip.id
                      ? 'bg-white text-black border-white'
                      : 'bg-[#18181D] text-white border-white/15 hover:border-white/40'
                  }`}
                >
                  <span>{clip.emoji || '🔊'}</span>
                  <span>{clip.name}</span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Bottom Controls Dock (when connected to Voice Room) */}
      {isJoined && (
        <nav
          aria-label="Voice room controls"
          className="px-4 py-3 border-t border-white/10 bg-[#0A0A0A] pb-[max(0.75rem,env(safe-area-inset-bottom))] shrink-0"
        >
          <div className="max-w-xl mx-auto grid grid-cols-5 gap-2">
            <button
              type="button"
              onClick={onToggleMute}
              aria-pressed={isMuted}
              className={`min-h-[56px] rounded-2xl border px-1 py-1.5 flex flex-col items-center justify-center gap-1 cursor-pointer press-scale ${
                isMuted
                  ? 'bg-[#22222A] border-white/35 text-white'
                  : 'bg-[#151518] border-white/10 text-white hover:border-white/25'
              }`}
            >
              {isMuted ? <MicOff className="w-4 h-4 text-[#DC2626]" /> : <Mic className="w-4 h-4" />}
              <span className="text-[10px] font-semibold">{isMuted ? 'Unmute' : 'Mute'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleDeafen}
              aria-pressed={isDeafened}
              className={`min-h-[56px] rounded-2xl border px-1 py-1.5 flex flex-col items-center justify-center gap-1 cursor-pointer press-scale ${
                isDeafened
                  ? 'bg-[#22222A] border-white/35 text-white'
                  : 'bg-[#151518] border-white/10 text-white hover:border-white/25'
              }`}
            >
              {isDeafened ? <HeadphoneOff className="w-4 h-4 text-[#DC2626]" /> : <Headphones className="w-4 h-4" />}
              <span className="text-[10px] font-semibold">{isDeafened ? 'Undeafen' : 'Deafen'}</span>
            </button>

            <button
              type="button"
              disabled={togglingShare || (!isScreenSharing && !canSupportScreenShare())}
              onClick={() => void handleShareClick()}
              aria-pressed={isScreenSharing}
              className={`min-h-[56px] rounded-2xl border px-1 py-1.5 flex flex-col items-center justify-center gap-1 cursor-pointer disabled:opacity-40 press-scale ${
                isScreenSharing
                  ? 'bg-white text-black border-white'
                  : 'bg-[#151518] border-white/10 text-white hover:border-white/25'
              }`}
            >
              {togglingShare ? (
                <LoadingSpinner size="xs" inverted={isScreenSharing} />
              ) : (
                <MonitorUp className="w-4 h-4" />
              )}
              <span className="text-[10px] font-semibold">Screen</span>
            </button>

            <button
              type="button"
              onClick={onOpenChannelChat}
              className="min-h-[56px] rounded-2xl bg-[#151518] border border-white/10 hover:border-white/25 text-white px-1 py-1.5 flex flex-col items-center justify-center gap-1 cursor-pointer press-scale"
            >
              <MessageSquare className="w-4 h-4" />
              <span className="text-[10px] font-semibold">Chat</span>
            </button>

            <button
              type="button"
              disabled={leaving}
              onClick={() => void handleLeave()}
              className="min-h-[56px] rounded-2xl bg-[#1A1214] border border-[#DC2626]/45 hover:border-[#DC2626]/70 text-white px-1 py-1.5 flex flex-col items-center justify-center gap-1 cursor-pointer disabled:opacity-50 press-scale"
            >
              {leaving ? <LoadingSpinner size="xs" /> : <PhoneOff className="w-4 h-4 text-[#DC2626]" />}
              <span className="text-[10px] font-semibold">Leave</span>
            </button>
          </div>
        </nav>
      )}
    </div>
  );
};
