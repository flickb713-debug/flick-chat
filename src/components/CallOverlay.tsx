import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CameraOff,
  Mic,
  MicOff,
  MonitorUp,
  Phone,
  PhoneOff,
  RefreshCw,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';
import { callManager, type CallSession } from '../lib/callManager';
import type { Profile } from '../types/flick';

interface CallOverlayProps {
  session: CallSession | null;
  currentUser: Profile;
}

function formatCallDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function resolveHandle(profile: Profile): string {
  const cleanUsername = typeof profile.username === 'string' ? profile.username.trim() : '';
  if (cleanUsername) return `@${cleanUsername}`;
  return profile.flick_id || '@player';
}

export const CallOverlay: React.FC<CallOverlayProps> = ({ session, currentUser }) => {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const selfProfile = session?.self ?? currentUser;

  useEffect(() => {
    if (!session || session.state !== 'connected' || !session.startedAt) {
      setElapsedSeconds(0);
      return;
    }
    const updateTimer = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - session.startedAt!) / 1000)));
    };
    updateTimer();
    const timer = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(timer);
  }, [session?.callId, session?.state, session?.startedAt]);

  useEffect(() => {
    const videoEl = localVideoRef.current;
    if (!videoEl) return;
    if (!session?.localStream || !session.localVideoActive) {
      videoEl.srcObject = null;
      return;
    }
    if (videoEl.srcObject !== session.localStream) {
      videoEl.srcObject = session.localStream;
    }
    void videoEl.play().catch(() => {});
  }, [session?.localStream, session?.localVideoActive, session?.type, session?.isScreenSharing]);

  useEffect(() => {
    const videoEl = remoteVideoRef.current;
    if (!videoEl) return;
    if (!session?.remoteStream || !session.remoteVideoActive) {
      videoEl.srcObject = null;
      return;
    }
    if (videoEl.srcObject !== session.remoteStream) {
      videoEl.srcObject = session.remoteStream;
    }
    void videoEl.play().catch(() => {});
  }, [session?.remoteStream, session?.remoteVideoActive, session?.type]);

  useEffect(() => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    if (!session?.remoteStream) {
      audioEl.srcObject = null;
      return;
    }
    if (audioEl.srcObject !== session.remoteStream) {
      audioEl.srcObject = session.remoteStream;
    }
    void audioEl.play().catch(() => {});
  }, [session?.remoteStream]);

  const statusText = useMemo(() => {
    if (!session) return '';
    if (session.state === 'failed') return 'Call failed';
    if (session.state === 'initiating') return 'Starting call...';
    if (session.state === 'ringing') return session.isCaller ? 'Ringing...' : 'Incoming call';
    if (session.state === 'accepted' || session.state === 'connecting') return 'Connecting...';
    if (session.state === 'connected') return formatCallDuration(elapsedSeconds);
    return session.state;
  }, [session, elapsedSeconds]);

  if (!session) return null;

  const isIncomingRinging = !session.isCaller && session.state === 'ringing';
  const showVideoLayout =
    session.type === 'video' ||
    session.localVideoActive ||
    session.remoteVideoActive ||
    session.isScreenSharing;
  const localMirrored = !session.isScreenSharing && session.facingMode === 'user';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${session.type === 'video' ? 'Video' : 'Voice'} call with ${session.peer.display_name}`}
      className="fixed inset-0 z-50 bg-[#050505] text-white flex flex-col justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] overflow-y-auto"
    >
      {/* Hidden audio playback element for remote audio stream */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Top Header with FLICK CHAT Shark Branding & Status */}
      <header className="w-full max-w-lg mx-auto flex items-center justify-between gap-3 py-1 shrink-0">
        <BrandLogo size="sm" showWordmark />
        <div className="flex items-center gap-2 text-xs text-white/80 font-mono-tabular">
          {session.isScreenSharing && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#DC2626]/20 border border-[#DC2626]/50 px-2.5 py-0.5 text-[10px] font-semibold text-white">
              <span className="w-1.5 h-1.5 rounded-full bg-[#DC2626] animate-pulse" />
              Live Screen
            </span>
          )}
          <span>
            {session.isScreenSharing
              ? 'Sharing Screen'
              : session.remoteScreenSharing
              ? 'Viewing Screen'
              : session.type === 'video'
              ? 'Video Call'
              : 'Voice Call'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="text-white font-semibold">{statusText}</span>
        </div>
      </header>

      {/* Error / Permission / Limitation Notice */}
      {(session.error || session.mediaNotice) && (
        <div
          role="alert"
          className="w-full max-w-lg mx-auto mt-3 rounded-2xl bg-[#131317] border border-white/20 px-4 py-3 flex items-start gap-3 shadow-[0_12px_32px_rgba(0,0,0,0.75)] shrink-0"
        >
          <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-xs sm:text-sm text-white leading-relaxed">
              {session.error || session.mediaNotice}
            </p>
          </div>
          <button
            type="button"
            onClick={() => callManager.dismissError()}
            aria-label="Dismiss call notice"
            className="min-h-[32px] min-w-[32px] rounded-lg flex items-center justify-center text-white/70 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Call Content */}
      <main className="flex-1 w-full max-w-lg mx-auto flex flex-col justify-center py-4 gap-4 min-h-0">
        {session.state === 'failed' ? (
          <div className="rounded-[26px] bg-[#111114] border border-white/15 p-6 flex flex-col items-center text-center shadow-[0_18px_48px_rgba(0,0,0,0.8)]">
            <Avatar
              src={session.peer.avatar_url}
              name={session.peer.display_name}
              size="xl"
              shape="circle"
              decorationId={session.peer.equipped_decoration_id}
            />
            <h2 className="mt-4 font-display text-xl font-bold text-white">
              {session.peer.display_name}
            </h2>
            <p className="text-sm text-[#A1A1AA] mt-0.5">{resolveHandle(session.peer)}</p>
            <p className="mt-4 text-sm text-white/85 max-w-xs">
              {session.error || 'Unable to connect call.'}
            </p>
            <button
              type="button"
              onClick={() => callManager.cleanup()}
              className="mt-6 min-h-[46px] px-6 rounded-2xl bg-[#1C1C22] border border-white/15 text-sm font-semibold text-white hover:border-white/30 active:scale-95 transition-transform cursor-pointer"
            >
              Close
            </button>
          </div>
        ) : isIncomingRinging ? (
          <div className="rounded-[26px] bg-[#111114] border border-white/15 p-6 sm:p-8 flex flex-col items-center text-center shadow-[0_18px_48px_rgba(0,0,0,0.8)]">
            <Avatar
              src={session.peer.avatar_url}
              name={session.peer.display_name}
              size="2xl"
              shape="circle"
              ring
              decorationId={session.peer.equipped_decoration_id}
            />
            <p className="mt-5 text-xs uppercase tracking-[0.2em] text-white/65">
              Incoming {session.type === 'video' ? 'Video' : 'Voice'} Call
            </p>
            <h2 className="mt-2 font-display text-2xl font-bold text-white">
              {session.peer.display_name}
            </h2>
            <p className="text-sm text-[#A1A1AA] mt-1">{resolveHandle(session.peer)}</p>

            <div className="mt-8 w-full grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => callManager.declineCall(session.callId, session.peer.id)}
                className="min-h-[54px] rounded-2xl bg-[#1A1214] border border-[#DC2626]/40 hover:bg-[#261518] text-white font-semibold text-sm flex items-center justify-center gap-2 active:scale-95 transition-transform cursor-pointer"
              >
                <PhoneOff className="w-5 h-5 text-[#DC2626]" />
                <span>Decline</span>
              </button>
              <button
                type="button"
                onClick={() => void callManager.acceptCurrentIncomingCall()}
                className="min-h-[54px] rounded-2xl bg-white hover:bg-white/90 text-black font-semibold text-sm flex items-center justify-center gap-2 active:scale-95 transition-transform cursor-pointer"
              >
                {session.type === 'video' ? (
                  <Video className="w-5 h-5 text-black" />
                ) : (
                  <Phone className="w-5 h-5 text-black" />
                )}
                <span>Accept</span>
              </button>
            </div>
          </div>
        ) : showVideoLayout ? (
          <div className="flex-1 flex flex-col gap-3 min-h-[380px] max-h-[680px]">
            {/* Remote Participant Video Stage */}
            <div className="relative flex-1 min-h-[210px] rounded-[26px] bg-[#0B0B0E] border border-white/15 overflow-hidden shadow-[0_18px_48px_rgba(0,0,0,0.8)] flex flex-col items-center justify-center">
              {session.remoteStream && session.remoteVideoActive ? (
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  className={`w-full h-full ${
                    session.remoteScreenSharing ? 'object-contain bg-black' : 'object-cover'
                  }`}
                />
              ) : (
                <div className="flex flex-col items-center justify-center p-6 text-center">
                  <Avatar
                    src={session.peer.avatar_url}
                    name={session.peer.display_name}
                    size="xl"
                    shape="circle"
                    decorationId={session.peer.equipped_decoration_id}
                  />
                  <h2 className="mt-3 font-display text-lg font-bold text-white">
                    {session.peer.display_name}
                  </h2>
                  <p className="text-xs text-[#A1A1AA] mt-0.5">{resolveHandle(session.peer)}</p>
                  <p className="mt-2 text-xs text-white/70">
                    {session.state === 'connected'
                      ? `${session.peer.display_name}'s camera is off`
                      : statusText}
                  </p>
                </div>
              )}

              {session.remoteScreenSharing && session.remoteVideoActive && (
                <div className="absolute top-3 left-3 px-2.5 py-1 rounded-xl bg-black/80 border border-[#DC2626]/45 flex items-center gap-1.5 backdrop-blur-sm">
                  <MonitorUp className="w-3.5 h-3.5 text-[#DC2626]" />
                  <span className="text-[11px] font-semibold text-white">
                    {session.peer.display_name} is sharing screen
                  </span>
                </div>
              )}

              <div className="absolute bottom-3 left-3 px-3 py-1.5 rounded-xl bg-black/70 border border-white/10 backdrop-blur-sm">
                <p className="text-xs font-semibold text-white leading-tight">
                  {session.peer.display_name}
                </p>
                <p className="text-[11px] text-white/70 leading-tight">
                  {resolveHandle(session.peer)}
                </p>
              </div>
            </div>

            {/* Your Live Camera / Screen Share Preview Box */}
            <div className="relative h-48 sm:h-56 rounded-[26px] bg-[#111114] border border-white/15 overflow-hidden shadow-[0_18px_48px_rgba(0,0,0,0.8)] flex flex-col items-center justify-center shrink-0">
              {session.localStream && session.localVideoActive ? (
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full ${
                    session.isScreenSharing ? 'object-contain bg-black' : 'object-cover'
                  } ${localMirrored ? 'scale-x-[-1]' : ''}`}
                />
              ) : (
                <div className="flex flex-col items-center justify-center p-4 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-[#18181D] border border-white/15 flex items-center justify-center mb-2">
                    <CameraOff className="w-5 h-5 text-white/80" />
                  </div>
                  <p className="text-sm font-semibold text-white">{selfProfile.display_name}</p>
                  <p className="text-xs text-[#A1A1AA] mt-0.5">{resolveHandle(selfProfile)}</p>
                  <button
                    type="button"
                    onClick={() => void callManager.toggleVideo(false)}
                    className="mt-3 min-h-[38px] px-4 rounded-xl bg-[#1B1B22] border border-white/15 text-xs font-semibold text-white hover:border-white/30 active:scale-95 transition-transform cursor-pointer"
                  >
                    Turn Camera On
                  </button>
                </div>
              )}

              <div className="absolute bottom-3 left-3 px-3 py-1.5 rounded-xl bg-black/70 border border-white/10 backdrop-blur-sm">
                <p className="text-xs font-semibold text-white leading-tight">
                  {selfProfile.display_name}
                </p>
                <p className="text-[11px] text-white/70 leading-tight">
                  {session.isScreenSharing ? 'Screen Share Active' : resolveHandle(selfProfile)}
                </p>
              </div>

              {session.isScreenSharing && (
                <button
                  type="button"
                  onClick={() => void callManager.stopScreenShare({ restoreCamera: true })}
                  aria-label="Stop sharing screen"
                  className="absolute top-3 right-3 min-h-[38px] px-3 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg active:scale-95 transition-transform cursor-pointer"
                >
                  <MonitorUp className="w-3.5 h-3.5" />
                  <span>Stop Share</span>
                </button>
              )}

              {session.localVideoActive && !session.isScreenSharing && (
                <button
                  type="button"
                  onClick={() => void callManager.switchCamera()}
                  aria-label="Switch camera"
                  title="Switch camera"
                  className="absolute top-3 right-3 min-h-[44px] min-w-[44px] rounded-2xl bg-black/70 border border-white/15 text-white hover:border-white/35 flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4 text-white" />
                </button>
              )}
            </div>
          </div>
        ) : (
          /* Redesigned Voice Call Screen: Two Large Vertical 26px Rounded Profile Boxes */
          <div className="flex flex-col gap-4 w-full">
            {/* BOX 1 — OTHER USER */}
            <section
              aria-label="Other participant profile"
              className="rounded-[26px] bg-[#111114] border border-white/15 px-6 py-7 flex flex-col items-center text-center shadow-[0_18px_48px_rgba(0,0,0,0.75)]"
            >
              <Avatar
                src={session.peer.avatar_url}
                name={session.peer.display_name}
                size="xl"
                shape="circle"
                status={session.peer.status}
                showStatus={session.peer.show_online_status}
                decorationId={session.peer.equipped_decoration_id}
              />
              <h2 className="mt-4 font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
                {session.peer.display_name}
              </h2>
              <p className="text-sm text-[#A1A1AA] mt-1">{resolveHandle(session.peer)}</p>
              <p className="text-xs text-white/70 mt-3">{statusText}</p>
            </section>

            {/* BOX 2 — YOUR PROFILE */}
            <section
              aria-label="Your profile"
              className="rounded-[26px] bg-[#111114] border border-white/15 px-6 py-7 flex flex-col items-center text-center shadow-[0_18px_48px_rgba(0,0,0,0.75)]"
            >
              <Avatar
                src={selfProfile.avatar_url}
                name={selfProfile.display_name}
                size="xl"
                shape="circle"
                status={selfProfile.status}
                showStatus={selfProfile.show_online_status}
                decorationId={selfProfile.equipped_decoration_id}
              />
              <h2 className="mt-4 font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
                {selfProfile.display_name}
              </h2>
              <p className="text-sm text-[#A1A1AA] mt-1">{resolveHandle(selfProfile)}</p>
              <p className="text-xs text-white/70 mt-3">
                {session.isMuted ? 'Microphone muted' : 'Microphone active'}
              </p>
            </section>
          </div>
        )}
      </main>

      {/* Bottom 28px Rounded Navigation Box (4 Equally Spaced Controls) */}
      {!isIncomingRinging && session.state !== 'failed' && (
        <nav
          aria-label="Call controls"
          className="w-full max-w-lg mx-auto rounded-[28px] bg-[#111114] border border-white/15 p-2.5 sm:p-3 shadow-[0_18px_48px_rgba(0,0,0,0.85)] shrink-0"
        >
          <div className="grid grid-cols-4 gap-2 sm:gap-2.5">
            {/* 1. Mute */}
            <button
              type="button"
              onClick={() => callManager.toggleMute(!session.isMuted)}
              aria-pressed={session.isMuted}
              className={`min-h-[64px] rounded-2xl border px-1.5 py-2 flex flex-col items-center justify-center gap-1.5 active:scale-95 transition-transform duration-150 cursor-pointer ${
                session.isMuted
                  ? 'bg-[#22222A] border-white/35'
                  : 'bg-[#17171C] border-white/10 hover:border-white/25'
              }`}
            >
              {session.isMuted ? (
                <MicOff className="w-5 h-5 text-white shrink-0" />
              ) : (
                <Mic className="w-5 h-5 text-white shrink-0" />
              )}
              <span className="text-[11px] font-medium text-white whitespace-nowrap">Mute</span>
            </button>

            {/* 2. Video Call */}
            <button
              type="button"
              onClick={() => void callManager.toggleVideo(session.localVideoActive && !session.isScreenSharing)}
              aria-pressed={session.localVideoActive && !session.isScreenSharing}
              className={`min-h-[64px] rounded-2xl border px-1.5 py-2 flex flex-col items-center justify-center gap-1.5 active:scale-95 transition-transform duration-150 cursor-pointer ${
                session.localVideoActive && !session.isScreenSharing
                  ? 'bg-[#22222A] border-white/35'
                  : 'bg-[#17171C] border-white/10 hover:border-white/25'
              }`}
            >
              {session.localVideoActive && !session.isScreenSharing ? (
                <VideoOff className="w-5 h-5 text-white shrink-0" />
              ) : (
                <Video className="w-5 h-5 text-white shrink-0" />
              )}
              <span className="text-[11px] font-medium text-white whitespace-nowrap">
                Video Call
              </span>
            </button>

            {/* 3. Share Screen */}
            <button
              type="button"
              onClick={() => void callManager.toggleScreenShare()}
              aria-pressed={session.isScreenSharing}
              className={`min-h-[64px] rounded-2xl border px-1.5 py-2 flex flex-col items-center justify-center gap-1.5 active:scale-95 transition-transform duration-150 cursor-pointer ${
                session.isScreenSharing
                  ? 'bg-[#22222A] border-white/35'
                  : 'bg-[#17171C] border-white/10 hover:border-white/25'
              }`}
            >
              <MonitorUp className="w-5 h-5 text-white shrink-0" />
              <span className="text-[11px] font-medium text-white whitespace-nowrap">
                Share Screen
              </span>
            </button>

            {/* 4. Call End (Red Icon Only for Call Termination) */}
            <button
              type="button"
              onClick={() => {
                if (session.isCaller && session.state === 'ringing') {
                  callManager.cancelCall(session.peer.id);
                } else {
                  callManager.terminateCall('ended');
                }
              }}
              className="min-h-[64px] rounded-2xl bg-[#1A1214] border border-[#DC2626]/35 hover:border-[#DC2626]/60 px-1.5 py-2 flex flex-col items-center justify-center gap-1.5 active:scale-95 transition-transform duration-150 cursor-pointer"
            >
              <PhoneOff className="w-5 h-5 text-[#DC2626] shrink-0" />
              <span className="text-[11px] font-medium text-white whitespace-nowrap">
                Call End
              </span>
            </button>
          </div>
        </nav>
      )}
    </div>
  );
};
