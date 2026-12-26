import { configureNativeVoiceAudio, ensureNativeCallPermissions } from './capacitorBridge';
import {
  isScreenShareSupported,
  startScreenShareCapture,
  stopNativeScreenShareIfActive,
  type ScreenShareCaptureSession,
} from './screenShareBridge';
import { appendLocalCallHistory, getEffectiveVideoConstraints } from './appPreferences';
import {
  acceptCallSession,
  cancelCallSession,
  createCallSession,
  declineCallSession,
  endCallSession,
  fetchPendingCallSessions,
  recordCallHistoryEntry,
} from '../services/flickApi';
import { supabase } from './supabase';
import type { Profile } from '../types/flick';

export type CallState =
  | 'idle'
  | 'initiating'
  | 'ringing'
  | 'accepted'
  | 'connecting'
  | 'connected'
  | 'ended'
  | 'declined'
  | 'missed'
  | 'cancelled'
  | 'failed';

export type CallType = 'voice' | 'video';
export type CameraFacingMode = 'user' | 'environment';

export interface CallSession {
  callId: string;
  type: CallType;
  peer: Profile;
  self: Profile | null;
  state: CallState;
  isCaller: boolean;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isMuted: boolean;
  isVideoOff: boolean;
  isSpeaker: boolean;
  isScreenSharing: boolean;
  remoteScreenSharing: boolean;
  facingMode: CameraFacingMode;
  localVideoActive: boolean;
  remoteVideoActive: boolean;
  startedAt: number | null;
  error: string | null;
  mediaNotice: string | null;
}

type RealtimeChannel = ReturnType<NonNullable<typeof supabase>['channel']>;

interface IncomingCallPayload {
  callId: string;
  type: CallType;
  from: string;
  to: string;
  callerProfile: Profile;
}

interface CallSignalPayload {
  callId: string;
  from?: string;
  to?: string;
  action?: 'offer-call' | 'accept-call' | 'decline-call' | 'cancel-call' | 'end-call' | 'call-mode';
  type?: CallType;
  reason?: string;
  videoActive?: boolean;
  screenSharing?: boolean;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

function buildIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ];

  const turnUrlsRaw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_TURN_URLS as string | undefined)
      : undefined;
  const turnUsername =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_TURN_USERNAME as string | undefined)
      : undefined;
  const turnCredential =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_TURN_CREDENTIAL as string | undefined)
      : undefined;

  if (turnUrlsRaw && turnUrlsRaw.trim()) {
    const urls = turnUrlsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      servers.push({
        urls,
        ...(turnUsername ? { username: turnUsername.trim() } : {}),
        ...(turnCredential ? { credential: turnCredential.trim() } : {}),
      });
    }
  }

  return servers;
}

function isTerminalCallState(state: CallState): boolean {
  return (
    state === 'ended' ||
    state === 'declined' ||
    state === 'missed' ||
    state === 'cancelled' ||
    state === 'failed'
  );
}

export function formatCallMediaError(
  err: unknown,
  context: 'mic' | 'camera' | 'screen' | 'connection'
): string {
  const rawName =
    err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
  const rawMsg =
    err instanceof Error
      ? err.message
      : err && typeof err === 'object' && 'message' in err
      ? String((err as { message: unknown }).message)
      : '';

  if (
    rawName === 'NotAllowedError' ||
    rawName === 'PermissionDeniedError' ||
    /permission/i.test(rawMsg) ||
    /denied/i.test(rawMsg)
  ) {
    if (context === 'camera') {
      return 'Camera permission denied. Allow camera access in your browser or Android App Settings to start video.';
    }
    if (context === 'screen') {
      return 'Screen share permission was cancelled or denied.';
    }
    return 'Microphone permission denied. Allow microphone access in your browser or Android App Settings.';
  }

  if (rawName === 'NotFoundError' || rawName === 'DevicesNotFoundError') {
    if (context === 'camera') {
      return 'No camera was detected on this device.';
    }
    return 'No microphone was detected on this device.';
  }

  if (rawName === 'NotReadableError' || rawName === 'TrackStartError') {
    if (context === 'camera') {
      return 'Camera is currently in use by another app or unavailable.';
    }
    return 'Microphone is currently in use by another app.';
  }

  if (rawName === 'OverconstrainedError') {
    return 'Requested camera mode is not supported on this device.';
  }

  if (rawName === 'NotSupportedError' || /not supported/i.test(rawMsg)) {
    if (context === 'screen') {
      return 'Screen sharing is not supported in this browser. Use the FLICK CHAT Android app or a desktop browser (Chrome or Edge).';
    }
    return 'WebRTC media capture is not supported in this browser.';
  }

  if (rawMsg) return rawMsg;
  if (context === 'camera') return 'Unable to start camera video.';
  if (context === 'screen') return 'Unable to start screen sharing.';
  if (context === 'connection') return 'Call connection failed. Please try again.';
  return 'Unable to access microphone.';
}

export function canSupportScreenShare(): boolean {
  return isScreenShareSupported();
}

export class WebRtcCallManager {
  private static instance: WebRtcCallManager;
  private peerConnection: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private screenStream: MediaStream | null = null;
  private screenShareSession: ScreenShareCaptureSession | null = null;
  private remoteStream: MediaStream | null = null;
  private channel: RealtimeChannel | null = null;
  private inboxChannel: RealtimeChannel | null = null;
  private inboxUserId: string | null = null;
  private selfProfile: Profile | null = null;
  private ringingTimer: number | null = null;
  private resendInviteTimer: number | null = null;
  private currentCallId: string | null = null;
  private listeners = new Set<(session: CallSession | null) => void>();
  private currentSession: CallSession | null = null;
  private pendingIceCandidates: RTCIceCandidateInit[] = [];
  private seenIncomingCallIds = new Set<string>();
  private loggedCallIds = new Set<string>();
  private makingOffer = false;
  private wasCameraActiveBeforeShare = false;

  private constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => {
        void stopNativeScreenShareIfActive();
      });
    }
  }

  public static getInstance(): WebRtcCallManager {
    if (!WebRtcCallManager.instance) {
      WebRtcCallManager.instance = new WebRtcCallManager();
    }
    return WebRtcCallManager.instance;
  }

  public subscribe(cb: (session: CallSession | null) => void): () => void {
    this.listeners.add(cb);
    cb(this.currentSession ? { ...this.currentSession } : null);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private emit() {
    const snapshot = this.currentSession ? { ...this.currentSession } : null;
    this.listeners.forEach((listener) => {
      try {
        listener(snapshot);
      } catch {
        // Ignore subscriber UI errors
      }
    });
  }

  private updateState(partial: Partial<CallSession>) {
    if (!this.currentSession) return;
    this.currentSession = { ...this.currentSession, ...partial };
    this.emit();
  }

  public listenForIncomingCalls(currentUser: Profile): () => void {
    this.selfProfile = currentUser;
    if (!supabase) return () => {};

    if (this.inboxChannel && this.inboxUserId === currentUser.id) {
      return () => {
        this.stopListeningForIncomingCalls(currentUser.id);
      };
    }

    if (this.inboxChannel) {
      void this.inboxChannel.unsubscribe();
      this.inboxChannel = null;
    }

    this.inboxUserId = currentUser.id;
    const channel = supabase.channel(`call-inbox:${currentUser.id}`);
    channel
      .on('broadcast', { event: 'incoming-call' }, async ({ payload }) => {
        const data = payload as IncomingCallPayload | undefined;
        if (!data || !data.callId || data.from === currentUser.id) return;
        if (this.seenIncomingCallIds.has(data.callId)) return;

        if (this.currentSession && !isTerminalCallState(this.currentSession.state)) {
          if (this.currentSession.callId === data.callId) return;
          // User is already on another active call — send decline signal cleanly
          await this.sendOneOffSignal(data.callId, {
            callId: data.callId,
            to: data.from,
            action: 'decline-call',
            reason: 'busy',
          });
          return;
        }

        this.seenIncomingCallIds.add(data.callId);
        if (this.seenIncomingCallIds.size > 50) {
          const oldest = this.seenIncomingCallIds.values().next().value;
          if (oldest) this.seenIncomingCallIds.delete(oldest);
        }

        this.currentCallId = data.callId;
        this.currentSession = {
          callId: data.callId,
          type: data.type === 'video' ? 'video' : 'voice',
          peer: data.callerProfile,
          self: currentUser,
          state: 'ringing',
          isCaller: false,
          localStream: null,
          remoteStream: null,
          isMuted: false,
          isVideoOff: data.type !== 'video',
          isSpeaker: true,
          isScreenSharing: false,
          remoteScreenSharing: false,
          facingMode: 'user',
          localVideoActive: false,
          remoteVideoActive: false,
          startedAt: null,
          error: null,
          mediaNotice: null,
        };
        this.emit();

        await this.setupSignaling(data.callId, data.callerProfile.id, currentUser.id);
      })
      .subscribe();

    this.inboxChannel = channel;

    return () => {
      this.stopListeningForIncomingCalls(currentUser.id);
    };
  }

  public stopListeningForIncomingCalls(userId?: string) {
    if (userId && this.inboxUserId !== userId) return;
    if (this.inboxChannel) {
      void this.inboxChannel.unsubscribe();
      this.inboxChannel = null;
    }
    this.inboxUserId = null;
  }

  /**
   * Recover ringing incoming calls stored in backend call_sessions when waking from
   * background/killed Android state or tapping an FCM notification.
   */
  public async recoverPendingCalls(currentUser: Profile): Promise<void> {
    this.selfProfile = currentUser;
    if (this.currentSession && !isTerminalCallState(this.currentSession.state)) {
      return;
    }
    try {
      const res = await fetchPendingCallSessions();
      const pending = (res.calls ?? []).filter(
        (c) => c.callee_id === currentUser.id && c.status === 'ringing' && c.caller
      );
      if (pending.length === 0) return;
      const latest = pending[0];
      if (this.seenIncomingCallIds.has(latest.id)) return;
      this.seenIncomingCallIds.add(latest.id);
      const rawCaller = latest.caller!;
      const nowIso = new Date().toISOString();
      const callerProfile: Profile = {
        id: rawCaller.id,
        flick_id: '',
        username: rawCaller.username,
        display_name: rawCaller.display_name,
        avatar_url: rawCaller.avatar_url ?? null,
        banner_url: null,
        bio: '',
        gender: 'male',
        status: 'online',
        favorite_games: [],
        privacy_profile: 'public',
        show_online_status: true,
        notification_prefs: {
          messages: true,
          friend_requests: true,
          group_invites: true,
          mentions: true,
          system: true,
        },
        last_seen_at: nowIso,
        created_at: nowIso,
      };

      this.currentCallId = latest.id;
      this.currentSession = {
        callId: latest.id,
        type: latest.call_type === 'video' ? 'video' : 'voice',
        peer: callerProfile,
        self: currentUser,
        state: 'ringing',
        isCaller: false,
        localStream: null,
        remoteStream: null,
        isMuted: false,
        isVideoOff: latest.call_type !== 'video',
        isSpeaker: true,
        isScreenSharing: false,
        remoteScreenSharing: false,
        facingMode: 'user',
        localVideoActive: false,
        remoteVideoActive: false,
        startedAt: null,
        error: null,
        mediaNotice: null,
      };
      this.emit();
      await this.setupSignaling(latest.id, callerProfile.id, currentUser.id);
    } catch {
      // Ignore silent recovery failures when offline
    }
  }

  private async waitForSubscribed(channel: RealtimeChannel, timeoutMs = 4500): Promise<void> {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve();
      };
      const timer = window.setTimeout(done, timeoutMs);
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          done();
        }
      });
    });
  }

  private async sendOneOffSignal(callId: string, payload: CallSignalPayload) {
    if (!supabase) return;
    const temp = supabase.channel(`call-signaling:${callId}`);
    await this.waitForSubscribed(temp, 2500);
    await temp.send({
      type: 'broadcast',
      event: 'call-signal',
      payload,
    });
    void temp.unsubscribe();
  }

  private async sendInboxInvite(peerId: string, payload: IncomingCallPayload) {
    if (!supabase) return;
    const inbox = supabase.channel(`call-inbox:${peerId}`);
    await this.waitForSubscribed(inbox, 3500);
    await inbox.send({
      type: 'broadcast',
      event: 'incoming-call',
      payload,
    });
    void inbox.unsubscribe();
  }

  private async acquireAudioAndOptionalVideo(
    wantsVideo: boolean,
    facingMode: CameraFacingMode
  ): Promise<{ stream: MediaStream; cameraError: string | null }> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Media devices API is unavailable in this environment.');
    }

    const nativePerms = await ensureNativeCallPermissions({
      camera: wantsVideo,
      microphone: true,
    });
    if (!nativePerms.microphoneGranted) {
      throw new Error(
        'Microphone permission denied. Allow microphone access in Android App Settings to make calls.'
      );
    }

    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };

    if (!wantsVideo) {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: false,
      });
      return { stream, cameraError: null };
    }

    if (!nativePerms.cameraGranted) {
      throw new Error(
        'Camera permission denied. Allow camera access in Android App Settings to make video calls.'
      );
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: getEffectiveVideoConstraints(facingMode),
      });
      return { stream, cameraError: null };
    } catch (firstErr) {
      const errName =
        firstErr && typeof firstErr === 'object' && 'name' in firstErr
          ? String((firstErr as { name: unknown }).name)
          : '';
      if (errName === 'OverconstrainedError') {
        const fallbackStream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: { facingMode },
        });
        return { stream: fallbackStream, cameraError: null };
      }
      throw firstErr;
    }
  }

  private async acquireCameraOnlyTrack(facingMode: CameraFacingMode): Promise<MediaStreamTrack> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera API is unavailable in this environment.');
    }

    const nativePerms = await ensureNativeCallPermissions({
      camera: true,
      microphone: false,
    });
    if (!nativePerms.cameraGranted) {
      throw new Error(
        'Camera permission denied. Allow camera access in Android App Settings to use video.'
      );
    }

    const candidates: MediaTrackConstraints[] = [
      getEffectiveVideoConstraints(facingMode),
      { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
      { facingMode },
      {},
    ];

    let lastError: unknown = null;
    for (const videoConstraint of candidates) {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: Object.keys(videoConstraint).length > 0 ? videoConstraint : true,
        });
        const [track] = camStream.getVideoTracks();
        if (track) return track;
      } catch (err) {
        lastError = err;
        const name =
          err && typeof err === 'object' && 'name' in err
            ? String((err as { name: unknown }).name)
            : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'NotFoundError') {
          throw err;
        }
      }
    }

    throw lastError ?? new Error('Unable to acquire camera video track.');
  }

  private refreshLocalStreamWithTracks(tracks: MediaStreamTrack[]): MediaStream {
    const nextStream = new MediaStream(tracks);
    this.localStream = nextStream;
    return nextStream;
  }

  private async upsertOutgoingVideoTrack(track: MediaStreamTrack | null): Promise<void> {
    const pc = this.peerConnection;
    if (!pc) return;

    const existingVideoSender = pc
      .getSenders()
      .find((s) => s.track?.kind === 'video' || (!s.track && pc.getTransceivers().some((t) => t.sender === s && t.receiver.track.kind === 'video')));

    if (existingVideoSender) {
      await existingVideoSender.replaceTrack(track);
      return;
    }

    if (track && this.localStream) {
      pc.addTrack(track, this.localStream);
      await this.renegotiateOffer();
    }
  }

  private async renegotiateOffer(): Promise<void> {
    const pc = this.peerConnection;
    const session = this.currentSession;
    if (!pc || !session || !this.channel || !this.currentCallId) return;
    if (this.makingOffer) return;

    try {
      this.makingOffer = true;
      const offer = await pc.createOffer();
      if (pc.signalingState !== 'stable') return;
      await pc.setLocalDescription(offer);
      await this.channel.send({
        type: 'broadcast',
        event: 'call-signal',
        payload: {
          callId: this.currentCallId,
          from: session.self?.id,
          to: session.peer.id,
          sdp: pc.localDescription ?? offer,
        } satisfies CallSignalPayload,
      });
    } catch {
      // Ignore transient renegotiation races; polite peer handles collision
    } finally {
      this.makingOffer = false;
    }
  }

  public async startCall(caller: Profile, peer: Profile, type: CallType) {
    this.cleanup();
    this.selfProfile = caller;
    const callId = `call-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    this.currentCallId = callId;

    this.currentSession = {
      callId,
      type,
      peer,
      self: caller,
      state: 'initiating',
      isCaller: true,
      localStream: null,
      remoteStream: null,
      isMuted: false,
      isVideoOff: type !== 'video',
      isSpeaker: true,
      isScreenSharing: false,
      remoteScreenSharing: false,
      facingMode: 'user',
      localVideoActive: false,
      remoteVideoActive: false,
      startedAt: null,
      error: null,
      mediaNotice: null,
    };
    this.emit();

    try {
      const { stream } = await this.acquireAudioAndOptionalVideo(type === 'video', 'user');
      if (this.currentCallId !== callId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      this.localStream = stream;
      const hasLiveVideo = stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled);

      void configureNativeVoiceAudio(true, true);

      this.updateState({
        localStream: stream,
        state: 'ringing',
        localVideoActive: hasLiveVideo,
        isVideoOff: !hasLiveVideo,
        error: null,
      });

      await this.setupSignaling(callId, peer.id, caller.id);

      // Persist authoritative call session on server + trigger high-priority Android FCM push
      void createCallSession({
        callId,
        calleeId: peer.id,
        callType: type,
      }).catch((apiErr) => {
        const msg = apiErr instanceof Error ? apiErr.message : '';
        if (/busy|already on a call/i.test(msg) && this.currentCallId === callId) {
          this.failAndRelease(`${peer.display_name || 'User'} is currently busy on another call.`);
        }
      });

      const invitePayload: IncomingCallPayload = {
        callId,
        type,
        from: caller.id,
        to: peer.id,
        callerProfile: caller,
      };

      await this.sendInboxInvite(peer.id, invitePayload);

      // Resend invite once in case peer's websocket was warming up
      this.resendInviteTimer = window.setTimeout(() => {
        if (this.currentSession?.callId === callId && this.currentSession.state === 'ringing') {
          void this.sendInboxInvite(peer.id, invitePayload);
        }
      }, 1400);

      // 35s ringing timeout
      this.ringingTimer = window.setTimeout(() => {
        if (this.currentSession?.callId === callId && this.currentSession.state === 'ringing') {
          this.terminateCall('missed');
        }
      }, 35_000);
    } catch (err) {
      const msg = formatCallMediaError(err, type === 'video' ? 'camera' : 'mic');
      this.failAndRelease(msg);
    }
  }

  public async acceptCurrentIncomingCall(): Promise<void> {
    const session = this.currentSession;
    if (!session || session.isCaller || session.state !== 'ringing') return;
    await this.acceptIncomingCall(session.callId, session.peer, session.type, session.self ?? undefined);
  }

  public async acceptIncomingCall(
    callId: string,
    peer: Profile,
    type: CallType,
    self?: Profile
  ) {
    const resolvedSelf = self ?? this.selfProfile ?? this.currentSession?.self ?? null;
    this.currentCallId = callId;
    this.currentSession = {
      callId,
      type,
      peer,
      self: resolvedSelf,
      state: 'accepted',
      isCaller: false,
      localStream: null,
      remoteStream: null,
      isMuted: false,
      isVideoOff: type !== 'video',
      isSpeaker: true,
      isScreenSharing: false,
      remoteScreenSharing: false,
      facingMode: 'user',
      localVideoActive: false,
      remoteVideoActive: false,
      startedAt: null,
      error: null,
      mediaNotice: null,
    };
    this.emit();

    try {
      const { stream } = await this.acquireAudioAndOptionalVideo(type === 'video', 'user');
      if (this.currentCallId !== callId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      this.localStream = stream;
      const hasLiveVideo = stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled);
      void configureNativeVoiceAudio(true, true);

      this.updateState({
        localStream: stream,
        state: 'connecting',
        localVideoActive: hasLiveVideo,
        isVideoOff: !hasLiveVideo,
        error: null,
      });

      await this.setupSignaling(callId, peer.id, resolvedSelf?.id ?? '');
      await this.initPeerConnection(peer.id, false);
      void acceptCallSession(callId).catch(() => {});

      await this.channel?.send({
        type: 'broadcast',
        event: 'call-signal',
        payload: {
          callId,
          type,
          from: resolvedSelf?.id ?? '',
          to: peer.id,
          action: 'accept-call',
        } satisfies CallSignalPayload,
      });
    } catch (err) {
      const msg = formatCallMediaError(err, type === 'video' ? 'camera' : 'mic');
      if (this.channel) {
        await this.channel.send({
          type: 'broadcast',
          event: 'call-signal',
          payload: {
            callId,
            to: peer.id,
            action: 'decline-call',
            reason: 'media-error',
          } satisfies CallSignalPayload,
        });
      }
      this.failAndRelease(msg);
    }
  }

  private recordCallHistory(
    status: 'completed' | 'missed' | 'declined' | 'cancelled',
    overrideSession?: CallSession | null
  ) {
    const session = overrideSession ?? this.currentSession;
    if (!session || !session.callId) return;
    if (this.loggedCallIds.has(session.callId)) return;
    this.loggedCallIds.add(session.callId);
    if (this.loggedCallIds.size > 100) {
      const first = this.loggedCallIds.values().next().value;
      if (first) this.loggedCallIds.delete(first);
    }
    const endedAtMs = Date.now();
    const durationSeconds =
      status === 'completed' && session.startedAt
        ? Math.max(0, Math.round((endedAtMs - session.startedAt) / 1000))
        : 0;
    const startedAtIso = new Date(session.startedAt ?? endedAtMs).toISOString();
    const endedAtIso = new Date(endedAtMs).toISOString();

    appendLocalCallHistory({
      id: session.callId,
      peer_id: session.peer.id ?? null,
      peer_name: session.peer.display_name || session.peer.username || 'FLICK User',
      peer_avatar_url: session.peer.avatar_url ?? null,
      call_type: session.type,
      direction: session.isCaller ? 'outgoing' : 'incoming',
      status,
      duration_seconds: durationSeconds,
      started_at: startedAtIso,
      ended_at: endedAtIso,
    });

    void recordCallHistoryEntry({
      peer_id: session.peer.id ?? null,
      peer_name: session.peer.display_name || session.peer.username || 'FLICK User',
      peer_avatar_url: session.peer.avatar_url ?? null,
      call_type: session.type,
      direction: session.isCaller ? 'outgoing' : 'incoming',
      status,
      duration_seconds: durationSeconds,
      started_at: startedAtIso,
      ended_at: endedAtIso,
    }).catch(() => {});
  }

  public declineCall(callId?: string, peerId?: string) {
    const resolvedCallId = callId ?? this.currentCallId;
    const resolvedPeerId = peerId ?? this.currentSession?.peer.id;
    this.recordCallHistory('declined');
    if (resolvedCallId) {
      void declineCallSession(resolvedCallId).catch(() => {});
    }
    if (resolvedCallId && resolvedPeerId) {
      if (this.channel) {
        void this.channel.send({
          type: 'broadcast',
          event: 'call-signal',
          payload: { callId: resolvedCallId, to: resolvedPeerId, action: 'decline-call' },
        });
      } else {
        void this.sendOneOffSignal(resolvedCallId, {
          callId: resolvedCallId,
          to: resolvedPeerId,
          action: 'decline-call',
        });
      }
    }
    this.cleanup();
  }

  public cancelCall(peerId?: string) {
    const resolvedPeerId = peerId ?? this.currentSession?.peer.id;
    this.recordCallHistory('cancelled');
    if (this.currentCallId) {
      void cancelCallSession(this.currentCallId, 'cancelled').catch(() => {});
    }
    if (this.currentCallId && this.channel && resolvedPeerId) {
      void this.channel.send({
        type: 'broadcast',
        event: 'call-signal',
        payload: { callId: this.currentCallId, to: resolvedPeerId, action: 'cancel-call' },
      });
    }
    this.cleanup();
  }

  public terminateCall(finalState: CallState = 'ended') {
    const status =
      finalState === 'missed'
        ? 'missed'
        : finalState === 'declined'
        ? 'declined'
        : finalState === 'cancelled'
        ? 'cancelled'
        : this.currentSession?.startedAt
        ? 'completed'
        : 'cancelled';
    this.recordCallHistory(status);
    if (this.currentCallId) {
      if (finalState === 'missed') {
        void cancelCallSession(this.currentCallId, 'missed').catch(() => {});
      } else {
        void endCallSession(this.currentCallId).catch(() => {});
      }
    }
    if (this.currentCallId && this.channel && this.currentSession) {
      void this.channel.send({
        type: 'broadcast',
        event: 'call-signal',
        payload: {
          callId: this.currentCallId,
          to: this.currentSession.peer.id,
          action: 'end-call',
        },
      });
    }
    this.cleanup();
  }

  public dismissError() {
    if (!this.currentSession) return;
    if (this.currentSession.state === 'failed') {
      this.cleanup();
      return;
    }
    this.updateState({ error: null, mediaNotice: null });
  }

  public toggleMute(muted: boolean) {
    if (this.localStream) {
      this.localStream.getAudioTracks().forEach((t) => {
        t.enabled = !muted;
      });
    }
    this.updateState({ isMuted: muted });
  }

  public async toggleSpeaker(speaker: boolean) {
    await configureNativeVoiceAudio(true, speaker);
    this.updateState({ isSpeaker: speaker });
  }

  public async toggleVideo(videoOff: boolean): Promise<void> {
    const session = this.currentSession;
    if (!session) return;

    if (!videoOff) {
      // User wants live camera ON (either from Voice Call -> Video Call or re-enabling camera)
      if (session.isScreenSharing) {
        await this.stopScreenShare({ restoreCamera: false });
      }

      const existingTrack = this.localStream
        ?.getVideoTracks()
        .find((t) => t.readyState === 'live');

      if (existingTrack) {
        existingTrack.enabled = true;
        this.updateState({
          type: 'video',
          isVideoOff: false,
          localVideoActive: true,
          error: null,
          mediaNotice: null,
        });
        await this.broadcastCallMode({ type: 'video', videoActive: true });
        return;
      }

      try {
        const camTrack = await this.acquireCameraOnlyTrack(session.facingMode);
        if (!this.currentSession || this.currentSession.callId !== session.callId) {
          camTrack.stop();
          return;
        }

        const audioTracks = this.localStream ? this.localStream.getAudioTracks() : [];
        const updatedStream = this.refreshLocalStreamWithTracks([...audioTracks, camTrack]);

        this.updateState({
          type: 'video',
          localStream: updatedStream,
          isVideoOff: false,
          localVideoActive: true,
          error: null,
          mediaNotice: null,
        });

        await this.upsertOutgoingVideoTrack(camTrack);
        await this.broadcastCallMode({ type: 'video', videoActive: true });
      } catch (err) {
        const msg = formatCallMediaError(err, 'camera');
        this.updateState({
          isVideoOff: true,
          localVideoActive: false,
          mediaNotice: msg,
        });
      }
      return;
    }

    // Turning camera OFF: stop the camera track so Android releases hardware sensor LED
    if (this.localStream) {
      const audioTracks = this.localStream.getAudioTracks();
      const videoTracks = this.localStream.getVideoTracks();
      videoTracks.forEach((t) => {
        t.enabled = false;
        t.stop();
      });
      const audioOnly = this.refreshLocalStreamWithTracks(audioTracks);
      await this.upsertOutgoingVideoTrack(null);
      this.updateState({
        localStream: audioOnly,
        isVideoOff: true,
        localVideoActive: false,
      });
      await this.broadcastCallMode({ type: this.currentSession?.type, videoActive: false });
    } else {
      this.updateState({ isVideoOff: true, localVideoActive: false });
    }
  }

  public async switchCamera(): Promise<void> {
    const session = this.currentSession;
    if (!session || session.isScreenSharing) return;

    const nextMode: CameraFacingMode = session.facingMode === 'user' ? 'environment' : 'user';

    // Release existing camera first — Android WebView requires releasing front before opening rear
    const audioTracks = this.localStream ? this.localStream.getAudioTracks() : [];
    const oldVideoTracks = this.localStream ? this.localStream.getVideoTracks() : [];
    oldVideoTracks.forEach((t) => {
      t.enabled = false;
      t.stop();
    });

    try {
      const nextTrack = await this.acquireCameraOnlyTrack(nextMode);
      if (!this.currentSession || this.currentSession.callId !== session.callId) {
        nextTrack.stop();
        return;
      }
      const nextStream = this.refreshLocalStreamWithTracks([...audioTracks, nextTrack]);
      await this.upsertOutgoingVideoTrack(nextTrack);
      this.updateState({
        type: 'video',
        localStream: nextStream,
        facingMode: nextMode,
        isVideoOff: false,
        localVideoActive: true,
        mediaNotice: null,
      });
    } catch (err) {
      const msg = formatCallMediaError(err, 'camera');
      this.updateState({
        localVideoActive: false,
        isVideoOff: true,
        mediaNotice: msg,
      });
    }
  }

  public async toggleScreenShare(): Promise<void> {
    const session = this.currentSession;
    if (!session) return;
    if (session.isScreenSharing) {
      await this.stopScreenShare({ restoreCamera: true });
    } else {
      await this.startScreenShare();
    }
  }

  public async startScreenShare(): Promise<void> {
    const session = this.currentSession;
    if (!session) return;

    if (!canSupportScreenShare()) {
      this.updateState({
        mediaNotice:
          'Screen sharing is not supported in this browser. Open FLICK CHAT in a desktop browser (Chrome or Edge) or the Android app to share your screen.',
      });
      return;
    }

    try {
      const captureSession = await startScreenShareCapture({
        onSystemStop: () => {
          void this.stopScreenShare({ restoreCamera: true });
        },
      });
      const displayStream = captureSession.stream;
      const [screenTrack] = displayStream.getVideoTracks();
      if (!screenTrack) {
        await captureSession.stop();
        this.updateState({
          mediaNotice: 'No video track was returned from screen capture.',
        });
        return;
      }

      if (!this.currentSession || this.currentSession.callId !== session.callId) {
        await captureSession.stop();
        return;
      }

      this.wasCameraActiveBeforeShare = session.localVideoActive && !session.isVideoOff;

      // Stop old camera tracks temporarily so hardware camera is released during share
      const audioTracks = this.localStream ? this.localStream.getAudioTracks() : [];
      if (this.localStream) {
        this.localStream.getVideoTracks().forEach((t) => t.stop());
      }

      if (this.screenShareSession) {
        await this.screenShareSession.stop();
        this.screenShareSession = null;
      }
      if (this.screenStream) {
        this.screenStream.getTracks().forEach((t) => t.stop());
      }
      this.screenShareSession = captureSession;
      this.screenStream = displayStream;

      screenTrack.onended = () => {
        void this.stopScreenShare({ restoreCamera: true });
      };

      const nextStream = this.refreshLocalStreamWithTracks([...audioTracks, screenTrack]);
      await this.upsertOutgoingVideoTrack(screenTrack);

      this.updateState({
        type: 'video',
        localStream: nextStream,
        isScreenSharing: true,
        isVideoOff: false,
        localVideoActive: true,
        mediaNotice: null,
      });
      await this.broadcastCallMode({ type: 'video', videoActive: true, screenSharing: true });
    } catch (err) {
      const msg = formatCallMediaError(err, 'screen');
      this.updateState({ mediaNotice: msg });
    }
  }

  public async stopScreenShare(options: { restoreCamera?: boolean } = {}): Promise<void> {
    const session = this.currentSession;
    const shouldRestoreCamera = options.restoreCamera ?? true;

    const activeCaptureSession = this.screenShareSession;
    this.screenShareSession = null;
    if (activeCaptureSession) {
      await activeCaptureSession.stop().catch(() => {});
    }

    if (this.screenStream) {
      this.screenStream.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      this.screenStream = null;
    }

    if (!session) return;

    const audioTracks = this.localStream ? this.localStream.getAudioTracks() : [];

    if (shouldRestoreCamera && this.wasCameraActiveBeforeShare) {
      try {
        const camTrack = await this.acquireCameraOnlyTrack(session.facingMode);
        const restoredStream = this.refreshLocalStreamWithTracks([...audioTracks, camTrack]);
        await this.upsertOutgoingVideoTrack(camTrack);
        this.wasCameraActiveBeforeShare = false;
        this.updateState({
          type: 'video',
          localStream: restoredStream,
          isScreenSharing: false,
          isVideoOff: false,
          localVideoActive: true,
          mediaNotice: null,
        });
        await this.broadcastCallMode({ type: 'video', videoActive: true, screenSharing: false });
        return;
      } catch (err) {
        const msg = formatCallMediaError(err, 'camera');
        const audioOnly = this.refreshLocalStreamWithTracks(audioTracks);
        await this.upsertOutgoingVideoTrack(null);
        this.wasCameraActiveBeforeShare = false;
        this.updateState({
          localStream: audioOnly,
          isScreenSharing: false,
          isVideoOff: true,
          localVideoActive: false,
          mediaNotice: msg,
        });
        await this.broadcastCallMode({ type: 'voice', videoActive: false, screenSharing: false });
        return;
      }
    }

    this.wasCameraActiveBeforeShare = false;
    const audioOnly = this.refreshLocalStreamWithTracks(audioTracks);
    await this.upsertOutgoingVideoTrack(null);
    this.updateState({
      type: session.remoteVideoActive ? 'video' : 'voice',
      localStream: audioOnly,
      isScreenSharing: false,
      isVideoOff: true,
      localVideoActive: false,
    });
    await this.broadcastCallMode({
      type: session.remoteVideoActive ? 'video' : 'voice',
      videoActive: false,
      screenSharing: false,
    });
  }

  private async broadcastCallMode(info: {
    type?: CallType;
    videoActive?: boolean;
    screenSharing?: boolean;
  }) {
    if (!this.channel || !this.currentCallId || !this.currentSession) return;
    await this.channel.send({
      type: 'broadcast',
      event: 'call-signal',
      payload: {
        callId: this.currentCallId,
        to: this.currentSession.peer.id,
        action: 'call-mode',
        ...info,
      } satisfies CallSignalPayload,
    });
  }

  private async setupSignaling(callId: string, peerId: string, _myUserId: string) {
    if (this.channel) {
      void this.channel.unsubscribe();
      this.channel = null;
    }
    if (!supabase) return;

    const channel = supabase.channel(`call-signaling:${callId}`);
    channel.on('broadcast', { event: 'call-signal' }, async ({ payload }) => {
      const data = payload as CallSignalPayload | undefined;
      if (!data || data.callId !== callId) return;
      if (this.currentCallId !== callId) return;

      if (data.action === 'decline-call') {
        this.recordCallHistory('declined');
        const msg =
          data.reason === 'busy'
            ? `${this.currentSession?.peer.display_name ?? 'User'} is currently on another call.`
            : data.reason === 'media-error'
            ? `${this.currentSession?.peer.display_name ?? 'User'} could not start camera or microphone.`
            : `${this.currentSession?.peer.display_name ?? 'Call'} was declined.`;
        this.failAndRelease(msg);
        return;
      }

      if (data.action === 'cancel-call' || data.action === 'end-call') {
        const status =
          data.action === 'cancel-call'
            ? 'missed'
            : this.currentSession?.startedAt
            ? 'completed'
            : 'missed';
        this.recordCallHistory(status);
        this.cleanup();
        return;
      }

      if (data.action === 'call-mode') {
        const hasRemoteVideo =
          typeof data.videoActive === 'boolean'
            ? data.videoActive
            : Boolean(this.remoteStream?.getVideoTracks().some((t) => t.readyState === 'live'));
        const nextRemoteSharing =
          typeof data.screenSharing === 'boolean'
            ? data.screenSharing && hasRemoteVideo
            : Boolean(this.currentSession?.remoteScreenSharing) && hasRemoteVideo;
        this.updateState({
          type:
            hasRemoteVideo || Boolean(this.currentSession?.localVideoActive) ? 'video' : 'voice',
          remoteVideoActive: hasRemoteVideo,
          remoteScreenSharing: nextRemoteSharing,
        });
        return;
      }

      if (data.action === 'accept-call' && this.currentSession?.isCaller) {
        if (this.ringingTimer) {
          window.clearTimeout(this.ringingTimer);
          this.ringingTimer = null;
        }
        if (this.resendInviteTimer) {
          window.clearTimeout(this.resendInviteTimer);
          this.resendInviteTimer = null;
        }
        this.updateState({ state: 'connecting' });
        await this.initPeerConnection(peerId, true);
        return;
      }

      if (data.sdp) {
        if (!this.peerConnection) {
          await this.initPeerConnection(peerId, false);
        }
        const pc = this.peerConnection;
        if (!pc) return;

        const isPolite = !this.currentSession?.isCaller;
        const offerCollision =
          data.sdp.type === 'offer' &&
          (this.makingOffer || pc.signalingState !== 'stable');
        if (offerCollision && !isPolite) {
          return;
        }

        try {
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
          await this.flushPendingIceCandidates();

          if (data.sdp.type === 'offer') {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await channel.send({
              type: 'broadcast',
              event: 'call-signal',
              payload: {
                callId,
                to: peerId,
                sdp: pc.localDescription ?? answer,
              } satisfies CallSignalPayload,
            });
          }
        } catch (err) {
          this.updateState({
            mediaNotice: formatCallMediaError(err, 'connection'),
          });
        }
        return;
      }

      if (data.candidate) {
        const pc = this.peerConnection;
        if (pc && pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(data.candidate)).catch(() => {});
        } else {
          this.pendingIceCandidates.push(data.candidate);
        }
      }
    });

    this.channel = channel;
    await this.waitForSubscribed(channel, 4500);
  }

  private async flushPendingIceCandidates() {
    const pc = this.peerConnection;
    if (!pc || !pc.remoteDescription || this.pendingIceCandidates.length === 0) return;
    const queued = [...this.pendingIceCandidates];
    this.pendingIceCandidates = [];
    for (const candidate of queued) {
      await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
    }
  }

  private async initPeerConnection(peerId: string, isInitiator: boolean) {
    if (this.peerConnection) return;

    const pc = new RTCPeerConnection({ iceServers: buildIceServers() });
    this.peerConnection = pc;

    if (this.localStream) {
      const tracks = this.localStream.getTracks();
      tracks.forEach((track) => {
        pc.addTrack(track, this.localStream!);
      });
    }

    pc.onicecandidate = (event) => {
      if (event.candidate && this.channel && this.currentCallId) {
        void this.channel.send({
          type: 'broadcast',
          event: 'call-signal',
          payload: {
            callId: this.currentCallId,
            to: peerId,
            candidate: event.candidate.toJSON(),
          } satisfies CallSignalPayload,
        });
      }
    };

    pc.ontrack = (event) => {
      const incomingStream = event.streams?.[0];
      if (!this.remoteStream) {
        this.remoteStream = new MediaStream();
      }

      if (incomingStream) {
        incomingStream.getTracks().forEach((track) => {
          if (!this.remoteStream!.getTracks().some((t) => t.id === track.id)) {
            this.remoteStream!.addTrack(track);
          }
        });
      } else if (event.track) {
        if (!this.remoteStream.getTracks().some((t) => t.id === event.track.id)) {
          this.remoteStream.addTrack(event.track);
        }
      }

      const clonedRemote = new MediaStream(this.remoteStream.getTracks());
      this.remoteStream = clonedRemote;

      const syncRemoteTrackState = () => {
        const videoLive = Boolean(
          this.remoteStream
            ?.getVideoTracks()
            .some((t) => t.readyState === 'live' && !t.muted)
        );
        this.updateState({
          remoteStream: this.remoteStream ? new MediaStream(this.remoteStream.getTracks()) : null,
          remoteVideoActive: videoLive,
          type:
            videoLive || Boolean(this.currentSession?.localVideoActive)
              ? 'video'
              : this.currentSession?.type ?? 'voice',
        });
      };

      if (event.track) {
        event.track.onunmute = syncRemoteTrackState;
        event.track.onmute = syncRemoteTrackState;
        event.track.onended = syncRemoteTrackState;
      }

      const hasRemoteVideo = clonedRemote
        .getVideoTracks()
        .some((t) => t.readyState === 'live');

      this.updateState({
        remoteStream: clonedRemote,
        remoteVideoActive: hasRemoteVideo,
        type:
          hasRemoteVideo || Boolean(this.currentSession?.localVideoActive)
            ? 'video'
            : this.currentSession?.type ?? 'voice',
        state: 'connected',
        startedAt: this.currentSession?.startedAt ?? Date.now(),
      });
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        this.updateState({
          state: 'connected',
          startedAt: this.currentSession?.startedAt ?? Date.now(),
        });
      } else if (pc.connectionState === 'failed') {
        this.failAndRelease('Connection failed. Please check your network and try again.');
      } else if (pc.connectionState === 'closed') {
        this.cleanup();
      }
    };

    if (isInitiator) {
      await this.renegotiateOffer();
    }
  }

  private releaseMediaAndPeer() {
    if (this.ringingTimer) {
      window.clearTimeout(this.ringingTimer);
      this.ringingTimer = null;
    }
    if (this.resendInviteTimer) {
      window.clearTimeout(this.resendInviteTimer);
      this.resendInviteTimer = null;
    }
    if (this.screenShareSession) {
      const capSession = this.screenShareSession;
      this.screenShareSession = null;
      void capSession.stop().catch(() => {});
    } else {
      void stopNativeScreenShareIfActive();
    }
    if (this.screenStream) {
      this.screenStream.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      this.screenStream = null;
    }
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
    if (this.remoteStream) {
      this.remoteStream.getTracks().forEach((t) => t.stop());
      this.remoteStream = null;
    }
    if (this.peerConnection) {
      this.peerConnection.onicecandidate = null;
      this.peerConnection.ontrack = null;
      this.peerConnection.onconnectionstatechange = null;
      this.peerConnection.close();
      this.peerConnection = null;
    }
    if (this.channel) {
      void this.channel.unsubscribe();
      this.channel = null;
    }
    this.pendingIceCandidates = [];
    this.makingOffer = false;
    this.wasCameraActiveBeforeShare = false;
    void configureNativeVoiceAudio(false, false);
  }

  private failAndRelease(message: string) {
    if (this.currentSession) {
      this.recordCallHistory(this.currentSession.startedAt ? 'completed' : 'missed');
    }
    this.releaseMediaAndPeer();
    this.currentCallId = null;
    if (this.currentSession) {
      this.currentSession = {
        ...this.currentSession,
        state: 'failed',
        localStream: null,
        remoteStream: null,
        localVideoActive: false,
        remoteVideoActive: false,
        isScreenSharing: false,
        remoteScreenSharing: false,
        error: message,
      };
      this.emit();
    }
  }

  public cleanup() {
    this.releaseMediaAndPeer();
    this.currentCallId = null;
    this.currentSession = null;
    this.emit();
  }
}

export const callManager = WebRtcCallManager.getInstance();
