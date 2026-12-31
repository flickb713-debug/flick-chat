export interface PendingNotificationPayload {
  idempotencyKey: string;
  type: string;
  conversationId?: string;
  groupId?: string;
  callId?: string;
  callerId?: string;
  callType?: string;
  announcementId?: string;
  pollId?: string;
  channelId?: string;
  inviteToken?: string;
  tagEventId?: string;
  receivedAt: number;
}

export type ResolvedNotificationTarget =
  | { kind: 'conversation'; conversationId: string }
  | { kind: 'friend_requests' }
  | { kind: 'incoming_call'; callId?: string; callerId?: string; callType?: string }
  | { kind: 'announcement'; announcementId?: string }
  | { kind: 'poll'; pollId: string; conversationId?: string | null; channelId?: string | null }
  | { kind: 'invite'; inviteToken: string }
  | { kind: 'tag_assigned'; tagEventId?: string }
  | { kind: 'home' };

const STORAGE_KEY = 'flick_pending_notification_v1';
const DEDUPE_TTL_MS = 30_000;
const STALE_PAYLOAD_MS = 10 * 60_000;

let memoryPending: PendingNotificationPayload | null = null;
const processedKeys = new Map<string, number>();

function isValidSafeId(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  return trimmed.length > 0 && trimmed.length <= 128 && /^[A-Za-z0-9_:-]+$/.test(trimmed);
}

function pruneProcessedKeys(now: number): void {
  for (const [k, ts] of processedKeys.entries()) {
    if (now - ts > DEDUPE_TTL_MS) {
      processedKeys.delete(k);
    }
  }
}

export function normalizeNotificationPayload(
  raw: Record<string, unknown> | null | undefined
): PendingNotificationPayload | null {
  if (!raw || typeof raw !== 'object') return null;

  const type = typeof raw.type === 'string' && raw.type.trim()
    ? raw.type.trim().toLowerCase()
    : typeof raw.category === 'string' && raw.category.trim()
    ? raw.category.trim().toLowerCase()
    : '';

  const conversationId = isValidSafeId(raw.conversationId)
    ? raw.conversationId.trim()
    : isValidSafeId(raw.conversation_id)
    ? raw.conversation_id.trim()
    : undefined;

  const groupId = isValidSafeId(raw.groupId)
    ? raw.groupId.trim()
    : isValidSafeId(raw.group_id)
    ? raw.group_id.trim()
    : undefined;

  const callId = isValidSafeId(raw.callId)
    ? raw.callId.trim()
    : isValidSafeId(raw.call_id)
    ? raw.call_id.trim()
    : undefined;

  const callerId = isValidSafeId(raw.callerId)
    ? raw.callerId.trim()
    : isValidSafeId(raw.caller_id)
    ? raw.caller_id.trim()
    : undefined;

  const callType =
    raw.callType === 'video' || raw.call_type === 'video'
      ? 'video'
      : raw.callType === 'voice' || raw.call_type === 'voice'
      ? 'voice'
      : undefined;

  const announcementId = isValidSafeId(raw.announcementId)
    ? raw.announcementId.trim()
    : isValidSafeId(raw.announcement_id)
    ? raw.announcement_id.trim()
    : undefined;

  const pollId = isValidSafeId(raw.pollId)
    ? raw.pollId.trim()
    : isValidSafeId(raw.poll_id)
    ? raw.poll_id.trim()
    : undefined;

  const channelId = isValidSafeId(raw.channelId)
    ? raw.channelId.trim()
    : isValidSafeId(raw.channel_id)
    ? raw.channel_id.trim()
    : undefined;

  const inviteToken =
    typeof raw.inviteToken === 'string' && raw.inviteToken.trim().length > 0 && raw.inviteToken.trim().length <= 160
      ? raw.inviteToken.trim()
      : undefined;

  const tagEventId = isValidSafeId(raw.tagEventId)
    ? raw.tagEventId.trim()
    : isValidSafeId(raw.tag_event_id)
    ? raw.tag_event_id.trim()
    : undefined;

  if (!type && !conversationId && !groupId && !callId && !announcementId && !pollId && !inviteToken && !tagEventId) {
    return null;
  }

  const rawKey =
    typeof raw.idempotencyKey === 'string' && raw.idempotencyKey.trim()
      ? raw.idempotencyKey.trim()
      : typeof raw.notificationId === 'string' && raw.notificationId.trim()
      ? raw.notificationId.trim()
      : `${type}:${pollId || tagEventId || conversationId || groupId || callId || announcementId || inviteToken || 'home'}`;

  return {
    idempotencyKey: rawKey.slice(0, 180),
    type: type || (pollId ? 'poll' : 'system'),
    conversationId,
    groupId,
    callId,
    callerId,
    callType,
    announcementId,
    pollId,
    channelId,
    inviteToken,
    tagEventId,
    receivedAt: Date.now(),
  };
}

export function capturePendingNotification(
  raw: Record<string, unknown> | null | undefined
): PendingNotificationPayload | null {
  const normalized = normalizeNotificationPayload(raw);
  if (!normalized) return null;

  const now = Date.now();
  pruneProcessedKeys(now);
  if (processedKeys.has(normalized.idempotencyKey)) {
    return null;
  }

  memoryPending = normalized;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    }
  } catch {
    // Ignore storage errors
  }
  return normalized;
}

export function consumePendingNotification(): PendingNotificationPayload | null {
  const now = Date.now();
  pruneProcessedKeys(now);

  let candidate = memoryPending;
  if (!candidate) {
    try {
      if (typeof sessionStorage !== 'undefined') {
        const raw = sessionStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as PendingNotificationPayload | null;
          if (parsed && typeof parsed.idempotencyKey === 'string' && typeof parsed.receivedAt === 'number') {
            candidate = parsed;
          }
        }
      }
    } catch {
      // Ignore parse errors
    }
  }

  memoryPending = null;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore
  }

  if (!candidate) return null;
  if (now - candidate.receivedAt > STALE_PAYLOAD_MS) return null;
  if (processedKeys.has(candidate.idempotencyKey)) return null;

  processedKeys.set(candidate.idempotencyKey, now);
  return candidate;
}

export function resolveNotificationTarget(
  payload: PendingNotificationPayload | null | undefined
): ResolvedNotificationTarget {
  if (!payload) return { kind: 'home' };

  const t = payload.type;
  if (t === 'tag_assigned' || payload.tagEventId) {
    return { kind: 'tag_assigned', tagEventId: payload.tagEventId };
  }
  if ((t === 'poll' || t === 'poll_announcement' || payload.pollId) && payload.pollId) {
    return {
      kind: 'poll',
      pollId: payload.pollId,
      conversationId: payload.conversationId || payload.groupId || null,
      channelId: payload.channelId || null,
    };
  }
  if (t === 'announcement' || t === 'app_update' || payload.announcementId) {
    return { kind: 'announcement', announcementId: payload.announcementId };
  }
  if (t === 'incoming_call' || t === 'call' || payload.callId) {
    return {
      kind: 'incoming_call',
      callId: payload.callId,
      callerId: payload.callerId,
      callType: payload.callType,
    };
  }
  if (payload.inviteToken && (t === 'group_invite' || t === 'invite')) {
    return { kind: 'invite', inviteToken: payload.inviteToken };
  }
  if (
    t === 'friend_request' ||
    t === 'friend_request_accepted' ||
    t === 'friend_request_rejected' ||
    t === 'friend_request_cancelled'
  ) {
    return { kind: 'friend_requests' };
  }
  if (payload.conversationId || payload.groupId) {
    return { kind: 'conversation', conversationId: payload.conversationId || payload.groupId! };
  }
  return { kind: 'home' };
}

export function resetNotificationDeepLinkForTests(): void {
  memoryPending = null;
  processedKeys.clear();
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore
  }
}
