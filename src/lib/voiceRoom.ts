import {
  configureNativeVoiceAudio,
  ensureNativeCallPermissions,
} from './capacitorBridge';
import {
  isScreenShareSupported,
  startScreenShareCapture,
  stopNativeScreenShareIfActive,
  type ScreenShareCaptureSession,
} from './screenShareBridge';
import { supabase } from './supabase';

export interface VoiceRoomSession {
  setMuted: (muted: boolean) => void;
  setDeafened: (deafened: boolean) => void;
  startScreenShare: () => Promise<MediaStream>;
  stopScreenShare: () => Promise<void>;
  isScreenSharing: () => boolean;
  leave: () => Promise<void>;
}

function buildVoiceIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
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

export function formatVoiceError(err: unknown, context: 'mic' | 'screen' | 'connection'): string {
  const name =
    err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    /permission|denied/i.test(msg)
  ) {
    if (context === 'screen') {
      return 'Screen sharing permission was cancelled or denied.';
    }
    return 'Microphone permission denied. Allow microphone access in your device or browser settings.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was detected on this device.';
  }
  if (name === 'NotSupportedError' || /not supported/i.test(msg)) {
    if (context === 'screen') {
      return 'Screen sharing is not supported in this browser. Open FLICK CHAT on desktop Chrome/Edge or the Android app.';
    }
    return 'Voice capture is not supported on this device.';
  }
  return msg || 'Unable to connect voice audio.';
}

/**
 * Joins a WebRTC mesh voice room signaled over Supabase Realtime Broadcast.
 * NOTE: Never called automatically during pre-join preview; only called after user presses "Join VC".
 */
export async function joinGroupVoiceRoom(params: {
  conversationId: string;
  channelId?: string | null;
  userId: string;
  audioBitrateKbps?: number;
  hdScreenShare?: boolean;
  onSpeakingChange: (speaking: boolean) => void;
  onError: (msg: string) => void;
  onRemoteScreenStream?: (peerId: string, stream: MediaStream) => void;
  onRemoteScreenStopped?: (peerId: string) => void;
  onLocalScreenStopped?: (reason?: string) => void;
  onPeerStateChange?: (peerId: string, state: 'connecting' | 'connected') => void;
  onRemoteSpeakingChange?: (peerId: string, speaking: boolean) => void;
}): Promise<VoiceRoomSession> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone access is unavailable in this environment.');
  }

  const nativePerms = await ensureNativeCallPermissions({ camera: false, microphone: true });
  if (!nativePerms.microphoneGranted) {
    throw new Error('Microphone permission denied on Android. Enable Microphone in App Settings.');
  }

  const localStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    video: false,
  });

  void configureNativeVoiceAudio(true, true);

  const peers = new Map<string, RTCPeerConnection>();
  const pendingCandidates = new Map<string, RTCIceCandidateInit[]>();
  const makingOfferMap = new Map<string, boolean>();
  const remoteAudios = new Map<string, HTMLAudioElement>();
  const remoteScreenPeers = new Set<string>();
  let isDeafened = false;
  let screenSession: ScreenShareCaptureSession | null = null;
  let screenTrack: MediaStreamTrack | null = null;
  let left = false;

  // Voice activity detection (lightweight RAF loop)
  let audioCtx: AudioContext | null = null;
  let rafId = 0;
  let lastSpeaking = false;

  try {
    audioCtx = new AudioContext();
    const source = audioCtx.createMediaStreamSource(localStream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    const dataArray = new Uint8Array(analyser.frequencyBinCount);

    const monitorSpeaking = () => {
      if (left) return;
      analyser.getByteFrequencyData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
      const avg = sum / dataArray.length;
      const isMuted = localStream.getAudioTracks().every((t) => !t.enabled);
      const speaking = !isMuted && avg > 18;
      if (speaking !== lastSpeaking) {
        lastSpeaking = speaking;
        params.onSpeakingChange(speaking);
        if (channel) {
          void channel.send({
            type: 'broadcast',
            event: 'voice-speaking',
            payload: { userId: params.userId, speaking },
          });
        }
      }
      rafId = requestAnimationFrame(monitorSpeaking);
    };
    rafId = requestAnimationFrame(monitorSpeaking);
  } catch {
    // Non-fatal if AudioContext cannot start; audio still streams
  }

  const client = supabase;
  const roomTopic = params.channelId
    ? `voice-room:${params.conversationId}:${params.channelId}`
    : `voice-room:${params.conversationId}`;
  let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;

  const renegotiateWithPeer = async (remoteUserId: string, pc: RTCPeerConnection) => {
    if (!channel || left) return;
    if (makingOfferMap.get(remoteUserId)) return;
    try {
      makingOfferMap.set(remoteUserId, true);
      const offer = await pc.createOffer();
      if (pc.signalingState !== 'stable') return;
      await pc.setLocalDescription(offer);
      await channel.send({
        type: 'broadcast',
        event: 'rtc-signal',
        payload: {
          from: params.userId,
          to: remoteUserId,
          sdp: pc.localDescription ?? offer,
        },
      });
    } catch {
      // Transient offer race ignored; polite peer resolves
    } finally {
      makingOfferMap.set(remoteUserId, false);
    }
  };

  const flushCandidates = async (remoteUserId: string, pc: RTCPeerConnection) => {
    if (!pc.remoteDescription) return;
    const queued = pendingCandidates.get(remoteUserId);
    if (!queued || queued.length === 0) return;
    pendingCandidates.delete(remoteUserId);
    for (const c of queued) {
      await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
    }
  };

  const createPeer = (remoteUserId: string, initiator: boolean) => {
    if (peers.has(remoteUserId)) return peers.get(remoteUserId)!;
    const pc = new RTCPeerConnection({ iceServers: buildVoiceIceServers() });
    peers.set(remoteUserId, pc);
    params.onPeerStateChange?.(remoteUserId, 'connecting');

    localStream.getTracks().forEach((track) => {
      const sender = pc.addTrack(track, localStream);
      if (track.kind === 'audio' && params.audioBitrateKbps && typeof sender.getParameters === 'function') {
        try {
          const current = sender.getParameters();
          if (current && Array.isArray(current.encodings) && current.encodings.length > 0) {
            current.encodings[0].maxBitrate = Math.max(64000, params.audioBitrateKbps * 1000);
            void sender.setParameters(current).catch(() => {});
          }
        } catch {
          // Ignore browsers without RTCRtpSender.setParameters support
        }
      }
    });
    if (screenTrack && screenTrack.readyState === 'live' && screenSession) {
      pc.addTrack(screenTrack, screenSession.stream);
    }

    pc.onicecandidate = (event) => {
      if (event.candidate && channel) {
        void channel.send({
          type: 'broadcast',
          event: 'rtc-signal',
          payload: {
            from: params.userId,
            to: remoteUserId,
            candidate: event.candidate.toJSON(),
          },
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        params.onPeerStateChange?.(remoteUserId, 'connected');
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        if (remoteScreenPeers.has(remoteUserId)) {
          remoteScreenPeers.delete(remoteUserId);
          params.onRemoteScreenStopped?.(remoteUserId);
        }
      }
    };

    pc.ontrack = (event) => {
      const [stream] = event.streams;
      if (event.track.kind === 'video') {
        const videoStream = stream ?? new MediaStream([event.track]);
        remoteScreenPeers.add(remoteUserId);
        params.onRemoteScreenStream?.(remoteUserId, videoStream);
        event.track.onended = () => {
          remoteScreenPeers.delete(remoteUserId);
          params.onRemoteScreenStopped?.(remoteUserId);
        };
        return;
      }

      if (!stream) return;
      let audio = remoteAudios.get(remoteUserId);
      if (!audio) {
        audio = new Audio();
        audio.autoplay = true;
        remoteAudios.set(remoteUserId, audio);
      }
      audio.srcObject = stream;
      audio.muted = isDeafened;
      void audio.play().catch(() => {});
    };

    if (initiator && channel) {
      void renegotiateWithPeer(remoteUserId, pc);
    }

    return pc;
  };

  if (client) {
    try {
      await client.from('voice_room_participants').upsert({
        conversation_id: params.conversationId,
        user_id: params.userId,
        is_muted: false,
        is_deafened: false,
      });

      channel = client.channel(roomTopic, {
        config: { presence: { key: params.userId } },
      });

      channel
        .on('broadcast', { event: 'rtc-signal' }, async ({ payload }) => {
          if (!payload || payload.to !== params.userId || payload.from === params.userId) return;
          const pc = createPeer(payload.from, false);
          try {
            if (payload.sdp) {
              const isPolite = params.userId > payload.from;
              const collision =
                payload.sdp.type === 'offer' &&
                (makingOfferMap.get(payload.from) || pc.signalingState !== 'stable');
              if (collision && !isPolite) {
                return;
              }
              await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
              await flushCandidates(payload.from, pc);
              if (payload.sdp.type === 'offer') {
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                await channel?.send({
                  type: 'broadcast',
                  event: 'rtc-signal',
                  payload: {
                    from: params.userId,
                    to: payload.from,
                    sdp: pc.localDescription ?? answer,
                  },
                });
              }
            } else if (payload.candidate) {
              if (pc.remoteDescription) {
                await pc.addIceCandidate(new RTCIceCandidate(payload.candidate)).catch(() => {});
              } else {
                const q = pendingCandidates.get(payload.from) ?? [];
                q.push(payload.candidate);
                pendingCandidates.set(payload.from, q);
              }
            }
          } catch (err) {
            params.onError(err instanceof Error ? err.message : 'Voice signaling error');
          }
        })
        .on('broadcast', { event: 'voice-screen-state' }, ({ payload }) => {
          if (!payload || payload.userId === params.userId) return;
          if (!payload.sharing && remoteScreenPeers.has(payload.userId)) {
            remoteScreenPeers.delete(payload.userId);
            params.onRemoteScreenStopped?.(payload.userId);
          }
        })
        .on('broadcast', { event: 'voice-speaking' }, ({ payload }) => {
          if (!payload || payload.userId === params.userId) return;
          params.onRemoteSpeakingChange?.(String(payload.userId), Boolean(payload.speaking));
        })
        .on('presence', { event: 'join' }, ({ newPresences }) => {
          for (const p of newPresences) {
            const remoteId = p.presence_ref || (p as { user_id?: string }).user_id;
            if (remoteId && remoteId !== params.userId && params.userId < remoteId) {
              createPeer(remoteId, true);
            }
          }
        })
        .on('presence', { event: 'leave' }, ({ leftPresences }) => {
          for (const p of leftPresences) {
            const remoteId = p.presence_ref || (p as { user_id?: string }).user_id;
            if (!remoteId) continue;
            params.onRemoteSpeakingChange?.(remoteId, false);
            const pc = peers.get(remoteId);
            if (pc) {
              pc.close();
              peers.delete(remoteId);
            }
            const audio = remoteAudios.get(remoteId);
            if (audio) {
              audio.srcObject = null;
              remoteAudios.delete(remoteId);
            }
            if (remoteScreenPeers.has(remoteId)) {
              remoteScreenPeers.delete(remoteId);
              params.onRemoteScreenStopped?.(remoteId);
            }
          }
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            await channel?.track({
              user_id: params.userId,
              channel_id: params.channelId ?? null,
            });
          }
        });
    } catch (err) {
      localStream.getTracks().forEach((t) => t.stop());
      cancelAnimationFrame(rafId);
      await audioCtx?.close().catch(() => {});
      void configureNativeVoiceAudio(false, false);
      throw err;
    }
  }

  const stopScreenShareInternal = async (notifyReason?: string) => {
    const activeCapture = screenSession;
    screenSession = null;
    screenTrack = null;

    if (activeCapture) {
      await activeCapture.stop().catch(() => {});
    } else {
      await stopNativeScreenShareIfActive();
    }

    for (const [remoteId, pc] of peers.entries()) {
      const videoSenders = pc.getSenders().filter((s) => s.track?.kind === 'video');
      for (const sender of videoSenders) {
        await sender.replaceTrack(null).catch(() => {});
      }
      if (videoSenders.length > 0) {
        await renegotiateWithPeer(remoteId, pc);
      }
    }

    if (channel) {
      void channel.send({
        type: 'broadcast',
        event: 'voice-screen-state',
        payload: { userId: params.userId, sharing: false },
      });
    }

    if (notifyReason) {
      params.onLocalScreenStopped?.(notifyReason);
    }
  };

  const handleBeforeUnload = () => {
    void stopNativeScreenShareIfActive();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', handleBeforeUnload);
  }

  return {
    setMuted(muted: boolean) {
      localStream.getAudioTracks().forEach((track) => {
        track.enabled = !muted;
      });
      if (client) {
        void client
          .from('voice_room_participants')
          .update({ is_muted: muted })
          .eq('conversation_id', params.conversationId)
          .eq('user_id', params.userId);
      }
    },
    setDeafened(deafened: boolean) {
      isDeafened = deafened;
      remoteAudios.forEach((audio) => {
        audio.muted = deafened;
      });
      if (client) {
        void client
          .from('voice_room_participants')
          .update({ is_deafened: deafened })
          .eq('conversation_id', params.conversationId)
          .eq('user_id', params.userId);
      }
    },
    async startScreenShare(): Promise<MediaStream> {
      if (!isScreenShareSupported()) {
        throw new Error(
          'Screen sharing is not supported in this browser. Open FLICK CHAT on desktop Chrome/Edge or the Android app.'
        );
      }
      if (screenSession) {
        return screenSession.stream;
      }

      const capture = await startScreenShareCapture({
        hd: Boolean(params.hdScreenShare),
        onSystemStop: (reason) => {
          void stopScreenShareInternal(reason || 'system_stopped');
        },
      });
      const [track] = capture.stream.getVideoTracks();
      if (!track) {
        await capture.stop();
        throw new Error('No screen video track returned.');
      }

      if (left) {
        await capture.stop();
        throw new Error('Voice room session ended.');
      }

      screenSession = capture;
      screenTrack = track;
      track.onended = () => {
        void stopScreenShareInternal('track_ended');
      };

      for (const [remoteId, pc] of peers.entries()) {
        const videoSender = pc
          .getSenders()
          .find(
            (s) =>
              s.track?.kind === 'video' ||
              (!s.track &&
                pc.getTransceivers().some((t) => t.sender === s && t.receiver.track.kind === 'video'))
          );
        if (videoSender) {
          await videoSender.replaceTrack(track);
        } else {
          pc.addTrack(track, capture.stream);
        }
        await renegotiateWithPeer(remoteId, pc);
      }

      if (channel) {
        void channel.send({
          type: 'broadcast',
          event: 'voice-screen-state',
          payload: { userId: params.userId, sharing: true },
        });
      }

      return capture.stream;
    },
    async stopScreenShare() {
      await stopScreenShareInternal();
    },
    isScreenSharing() {
      return Boolean(screenSession);
    },
    async leave() {
      if (left) return;
      left = true;
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', handleBeforeUnload);
      }
      cancelAnimationFrame(rafId);
      await stopScreenShareInternal();
      localStream.getTracks().forEach((t) => t.stop());
      peers.forEach((pc) => {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.close();
      });
      peers.clear();
      pendingCandidates.clear();
      remoteAudios.forEach((a) => {
        a.srcObject = null;
      });
      remoteAudios.clear();
      remoteScreenPeers.clear();
      await audioCtx?.close().catch(() => {});
      void configureNativeVoiceAudio(false, false);
      if (channel) {
        await channel.unsubscribe();
      }
      if (client) {
        await client
          .from('voice_room_participants')
          .delete()
          .eq('conversation_id', params.conversationId)
          .eq('user_id', params.userId);
      }
    },
  };
}
