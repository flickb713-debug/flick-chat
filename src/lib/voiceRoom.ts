import { supabase } from './supabase';

export interface VoiceRoomSession {
  setMuted: (muted: boolean) => void;
  setDeafened: (deafened: boolean) => void;
  leave: () => Promise<void>;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

/**
 * Joins a real WebRTC mesh voice room signaled over Supabase Realtime Broadcast.
 * Also supports local microphone level detection via Web Audio AnalyserNode.
 */
export async function joinGroupVoiceRoom(params: {
  conversationId: string;
  userId: string;
  onSpeakingChange: (speaking: boolean) => void;
  onError: (msg: string) => void;
}): Promise<VoiceRoomSession> {
  const localStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    video: false,
  });

  const peers = new Map<string, RTCPeerConnection>();
  const remoteAudios = new Map<string, HTMLAudioElement>();
  let isDeafened = false;

  // Voice activity detection (lightweight RAF loop)
  const audioCtx = new AudioContext();
  const source = audioCtx.createMediaStreamSource(localStream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 256;
  source.connect(analyser);
  const dataArray = new Uint8Array(analyser.frequencyBinCount);
  let rafId = 0;
  let lastSpeaking = false;

  const monitorSpeaking = () => {
    analyser.getByteFrequencyData(dataArray);
    let sum = 0;
    for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
    const avg = sum / dataArray.length;
    const isMuted = localStream.getAudioTracks().every((t) => !t.enabled);
    const speaking = !isMuted && avg > 18;
    if (speaking !== lastSpeaking) {
      lastSpeaking = speaking;
      params.onSpeakingChange(speaking);
    }
    rafId = requestAnimationFrame(monitorSpeaking);
  };
  rafId = requestAnimationFrame(monitorSpeaking);

  const client = supabase;
  let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;

  const createPeer = (remoteUserId: string, initiator: boolean) => {
    if (peers.has(remoteUserId)) return peers.get(remoteUserId)!;
    const pc = new RTCPeerConnection(RTC_CONFIG);
    peers.set(remoteUserId, pc);

    localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));

    pc.onicecandidate = (event) => {
      if (event.candidate && channel) {
        void channel.send({
          type: 'broadcast',
          event: 'rtc-signal',
          payload: {
            from: params.userId,
            to: remoteUserId,
            candidate: event.candidate,
          },
        });
      }
    };

    pc.ontrack = (event) => {
      const [stream] = event.streams;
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
      void pc.createOffer().then(async (offer) => {
        await pc.setLocalDescription(offer);
        await channel?.send({
          type: 'broadcast',
          event: 'rtc-signal',
          payload: { from: params.userId, to: remoteUserId, sdp: offer },
        });
      });
    }

    return pc;
  };

  if (client) {
    await client.from('voice_room_participants').upsert({
      conversation_id: params.conversationId,
      user_id: params.userId,
      is_muted: false,
      is_deafened: false,
    });

    channel = client.channel(`voice-room:${params.conversationId}`, {
      config: { presence: { key: params.userId } },
    });

    channel
      .on('broadcast', { event: 'rtc-signal' }, async ({ payload }) => {
        if (!payload || payload.to !== params.userId || payload.from === params.userId) return;
        const pc = createPeer(payload.from, false);
        try {
          if (payload.sdp) {
            await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
            if (payload.sdp.type === 'offer') {
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              await channel?.send({
                type: 'broadcast',
                event: 'rtc-signal',
                payload: { from: params.userId, to: payload.from, sdp: answer },
              });
            }
          } else if (payload.candidate) {
            await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
          }
        } catch (err) {
          params.onError(err instanceof Error ? err.message : 'Voice signaling error');
        }
      })
      .on('presence', { event: 'join' }, ({ newPresences }) => {
        for (const p of newPresences) {
          const remoteId = p.presence_ref || (p as { user_id?: string }).user_id;
          if (remoteId && remoteId !== params.userId && params.userId < remoteId) {
            createPeer(remoteId, true);
          }
        }
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel?.track({ user_id: params.userId });
        }
      });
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
    async leave() {
      cancelAnimationFrame(rafId);
      localStream.getTracks().forEach((t) => t.stop());
      peers.forEach((pc) => pc.close());
      peers.clear();
      remoteAudios.forEach((a) => {
        a.srcObject = null;
      });
      remoteAudios.clear();
      await audioCtx.close().catch(() => {});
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
