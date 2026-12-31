import type { SupabaseClient } from '@supabase/supabase-js';
import { getApps as getAdminApps } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';

export type PushCategory =
  | 'dm_message'
  | 'group_message'
  | 'group_invite'
  | 'incoming_call'
  | 'missed_call'
  | 'friend_request'
  | 'announcement'
  | 'poll'
  | 'system';

export type PushChannelId =
  | 'flick_calls_incoming'
  | 'flick_messages'
  | 'flick_invites'
  | 'flick_announcements'
  | 'flick_polls'
  | 'flick_general';

export interface SendPushInput {
  recipientId: string;
  actorId?: string | null;
  category: PushCategory;
  title: string;
  body: string;
  channelId: PushChannelId;
  tag?: string;
  idempotencyKey?: string;
  data: Record<string, string>;
}

export interface SendPushResult {
  sent: boolean;
  reason: string;
  messageId?: string;
  deliveredCount?: number;
  failedCount?: number;
}

export function isPushNotificationPrefEnabled(
  prefs: Record<string, unknown> | null | undefined,
  category: PushCategory
): boolean {
  if (!prefs || typeof prefs !== 'object') return true;
  if (category === 'dm_message' || category === 'group_message') return prefs.messages !== false;
  if (category === 'group_invite') return prefs.group_invites !== false;
  if (category === 'friend_request') return prefs.friend_requests !== false;
  if (category === 'incoming_call' || category === 'missed_call') return prefs.calls !== false;
  if (category === 'announcement') return prefs.announcements !== false && prefs.system !== false;
  if (category === 'poll') return prefs.polls !== false && prefs.system !== false;
  if (category === 'system') return prefs.system !== false;
  return true;
}

export function formatPushNotificationBody(
  body: string,
  prefs: Record<string, unknown> | null | undefined,
  category: PushCategory
): string {
  const hidePreview = Boolean(prefs && (prefs.hide_preview === true || prefs.privacy_hide_content === true));
  if (!hidePreview) return body.slice(0, 220);
  if (category === 'dm_message' || category === 'group_message') return 'New message';
  if (category === 'incoming_call') return 'Incoming call';
  if (category === 'missed_call') return 'Missed call';
  if (category === 'friend_request') return 'New friend activity';
  if (category === 'announcement') return 'New update available';
  if (category === 'poll') return 'New poll available — tap to vote';
  return 'New notification';
}

export function formatMessagePushPreview(params: {
  messageType?: string | null;
  content?: string | null;
}): string {
  const t = String(params.messageType || '').toLowerCase();
  if (t === 'image') return 'Sent a photo';
  if (t === 'video') return 'Sent a video';
  if (t === 'voice' || t === 'audio') return 'Sent a voice message';
  if (t === 'file' || t === 'document') return 'Sent a file';
  const cleaned = String(params.content || '').trim();
  return cleaned ? cleaned.slice(0, 160) : 'Sent a message';
}

export async function isBlockedPair(
  supabase: SupabaseClient,
  userA: string,
  userB: string
): Promise<boolean> {
  if (!userA || !userB || userA === userB) return false;
  const { data } = await supabase
    .from('friendships')
    .select('id')
    .eq('status', 'blocked')
    .or(
      `and(requester_id.eq.${userA},addressee_id.eq.${userB}),and(requester_id.eq.${userB},addressee_id.eq.${userA})`
    )
    .limit(1);
  return Array.isArray(data) && data.length > 0;
}

function isInvalidFcmTokenError(msg: string): boolean {
  return (
    msg.includes('registration-token-not-registered') ||
    msg.includes('invalid-registration-token') ||
    msg.includes('Requested entity was not found') ||
    msg.includes('not a valid FCM registration token')
  );
}

async function fetchUserDeviceTokens(
  supabase: SupabaseClient,
  userId: string,
  legacyToken: string | null
): Promise<string[]> {
  const tokenSet = new Set<string>();
  try {
    const { data, error } = await supabase
      .from('user_fcm_tokens')
      .select('fcm_token')
      .eq('user_id', userId)
      .eq('is_active', true)
      .limit(10);
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        const t = typeof row.fcm_token === 'string' ? row.fcm_token.trim() : '';
        if (t) tokenSet.add(t);
      }
    }
  } catch {
    // Table may not exist before migration 045 is applied
  }
  if (legacyToken && legacyToken.trim()) {
    tokenSet.add(legacyToken.trim());
  }
  return Array.from(tokenSet);
}

async function deactivateInvalidToken(
  supabase: SupabaseClient,
  userId: string,
  badToken: string
): Promise<void> {
  await supabase
    .from('profiles')
    .update({ push_token: null })
    .eq('id', userId)
    .eq('push_token', badToken)
    .then(() => undefined, () => undefined);

  await supabase
    .from('user_fcm_tokens')
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('fcm_token', badToken)
    .then(() => undefined, () => undefined);
}

async function tryRecordDeliveryIdempotency(
  supabase: SupabaseClient,
  input: SendPushInput
): Promise<boolean> {
  if (!input.idempotencyKey) return true;
  try {
    const { error } = await supabase.from('notification_deliveries').insert({
      idempotency_key: input.idempotencyKey.slice(0, 200),
      recipient_id: input.recipientId,
      category: input.category,
      target_id: input.data.pollId || input.data.announcementId || input.data.conversationId || input.data.callId || null,
      status: 'sent',
    });
    if (error) {
      // Duplicate unique key means already sent
      if (error.code === '23505') return false;
      // Missing table before migration 045 — allow send
      return true;
    }
    return true;
  } catch {
    return true;
  }
}

export async function sendPushToUser(
  supabase: SupabaseClient,
  input: SendPushInput,
  options?: { hasFirebaseAdminCredential?: boolean }
): Promise<SendPushResult> {
  if (!input.recipientId) {
    return { sent: false, reason: 'missing_recipient' };
  }
  if (input.actorId && input.actorId === input.recipientId) {
    return { sent: false, reason: 'self_notification_blocked' };
  }

  if (options?.hasFirebaseAdminCredential === false || getAdminApps().length === 0) {
    return { sent: false, reason: 'firebase_admin_unavailable' };
  }

  const { data: recipient, error } = await supabase
    .from('profiles')
    .select('id, push_token, notification_prefs')
    .eq('id', input.recipientId)
    .maybeSingle();

  if (error || !recipient) {
    return { sent: false, reason: 'recipient_not_found' };
  }

  const prefs =
    recipient.notification_prefs && typeof recipient.notification_prefs === 'object'
      ? (recipient.notification_prefs as Record<string, unknown>)
      : null;

  if (!isPushNotificationPrefEnabled(prefs, input.category)) {
    return { sent: false, reason: 'preference_disabled' };
  }

  if (input.actorId) {
    const blocked = await isBlockedPair(supabase, input.actorId, input.recipientId).catch(() => false);
    if (blocked) {
      return { sent: false, reason: 'blocked_relationship' };
    }
  }

  const legacyToken = typeof recipient.push_token === 'string' ? recipient.push_token.trim() : null;
  const tokens = await fetchUserDeviceTokens(supabase, input.recipientId, legacyToken);
  if (tokens.length === 0) {
    return { sent: false, reason: 'no_push_token' };
  }

  const allowedByIdempotency = await tryRecordDeliveryIdempotency(supabase, input);
  if (!allowedByIdempotency) {
    return { sent: false, reason: 'duplicate_suppressed' };
  }

  const isCall = input.category === 'incoming_call';
  const soundEnabled = prefs?.sound !== false;
  const vibrationEnabled = prefs?.vibration !== false;
  const finalBody = formatPushNotificationBody(input.body, prefs, input.category);

  const stringData: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.data)) {
    if (v !== undefined && v !== null) {
      stringData[k] = String(v);
    }
  }
  stringData.category = input.category;
  if (input.idempotencyKey) {
    stringData.idempotencyKey = input.idempotencyKey;
  }

  const messaging = getMessaging();
  let deliveredCount = 0;
  let failedCount = 0;
  let lastMessageId: string | undefined;
  let lastErrorReason = 'fcm_send_failed';

  await Promise.all(
    tokens.map(async (token) => {
      try {
        const messageId = await messaging.send({
          token,
          notification: {
            title: input.title.slice(0, 120),
            body: finalBody,
          },
          data: stringData,
          android: {
            priority: 'high',
            ttl: isCall ? 40_000 : 3_600_000,
            collapseKey: input.tag,
            notification: {
              channelId: input.channelId,
              tag: input.tag,
              priority: isCall ? 'max' : 'high',
              visibility: isCall ? 'public' : 'private',
              defaultSound: soundEnabled,
              defaultVibrateTimings: vibrationEnabled,
              clickAction: isCall ? 'FLICK_INCOMING_CALL' : undefined,
            },
          },
          webpush: {
            headers: {
              Urgency: isCall ? 'high' : 'normal',
            },
            notification: {
              title: input.title.slice(0, 120),
              body: finalBody,
              tag: input.tag,
              requireInteraction: isCall,
            },
          },
        });
        deliveredCount += 1;
        lastMessageId = messageId;
      } catch (err) {
        failedCount += 1;
        const msg = err instanceof Error ? err.message : 'fcm_send_failed';
        lastErrorReason = msg;
        if (isInvalidFcmTokenError(msg)) {
          await deactivateInvalidToken(supabase, input.recipientId, token);
        }
      }
    })
  );

  if (deliveredCount > 0) {
    return {
      sent: true,
      reason: 'ok',
      messageId: lastMessageId,
      deliveredCount,
      failedCount,
    };
  }
  return {
    sent: false,
    reason: lastErrorReason,
    deliveredCount: 0,
    failedCount,
  };
}

/**
 * Fan-out push notifications for a published announcement to all active users
 * using bounded concurrency and per-user idempotency keys to prevent duplicates.
 */
export async function sendAnnouncementPushBatch(
  supabase: SupabaseClient,
  params: {
    announcementId: string;
    title: string;
    version: string;
    description: string;
    idempotencyKey: string;
    recipientIds: string[];
    hasFirebaseAdminCredential?: boolean;
  }
): Promise<{ sentCount: number; skippedCount: number }> {
  let sentCount = 0;
  let skippedCount = 0;
  const BATCH_SIZE = 15;

  for (let i = 0; i < params.recipientIds.length; i += BATCH_SIZE) {
    const chunk = params.recipientIds.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      chunk.map((recipientId) =>
        sendPushToUser(
          supabase,
          {
            recipientId,
            category: 'announcement',
            title: `FLICK CHAT Update v${params.version}`,
            body: `${params.title} — ${params.description}`.slice(0, 180),
            channelId: 'flick_announcements',
            tag: `announcement-${params.announcementId}`,
            idempotencyKey: `${params.idempotencyKey}:${recipientId}`,
            data: {
              type: 'announcement',
              announcementId: params.announcementId,
              version: params.version,
              idempotencyKey: `${params.idempotencyKey}:${recipientId}`,
            },
          },
          { hasFirebaseAdminCredential: params.hasFirebaseAdminCredential }
        ).catch(() => ({ sent: false, reason: 'error' }))
      )
    );
    for (const r of results) {
      if (r.sent) sentCount += 1;
      else skippedCount += 1;
    }
  }

  return { sentCount, skippedCount };
}

/**
 * Fan-out push notifications for a published poll to eligible recipients
 * using bounded concurrency and per-user idempotency keys to prevent duplicates.
 */
export async function sendPollPushBatch(
  supabase: SupabaseClient,
  params: {
    pollId: string;
    title: string;
    description?: string;
    iconEmoji?: string;
    scope: 'global' | 'server' | 'dm';
    actorId?: string | null;
    conversationId?: string | null;
    channelId?: string | null;
    senderLabel?: string | null;
    idempotencyKey?: string;
    recipientIds: string[];
    hasFirebaseAdminCredential?: boolean;
  }
): Promise<{ sentCount: number; skippedCount: number }> {
  let sentCount = 0;
  let skippedCount = 0;
  const BATCH_SIZE = 15;
  const baseKey = params.idempotencyKey || `poll:${params.pollId}`;
  const uniqueIds = Array.from(new Set(params.recipientIds.filter(Boolean)));
  const icon = (params.iconEmoji || '📊').trim().slice(0, 8);
  const heading =
    params.scope === 'global'
      ? `${icon} ${params.title}`.slice(0, 120)
      : params.senderLabel
      ? `${icon} ${params.senderLabel}: ${params.title}`.slice(0, 120)
      : `${icon} New Poll: ${params.title}`.slice(0, 120);
  const summary = (params.description || '').trim()
    ? `${params.description!.trim()} — Tap to vote`.slice(0, 180)
    : 'Tap to vote now.';

  for (let i = 0; i < uniqueIds.length; i += BATCH_SIZE) {
    const chunk = uniqueIds.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      chunk.map((recipientId) => {
        const data: Record<string, string> = {
          type: params.scope === 'global' ? 'poll_announcement' : 'poll',
          pollId: params.pollId,
          scope: params.scope,
          idempotencyKey: `${baseKey}:${recipientId}`,
        };
        if (params.conversationId) data.conversationId = params.conversationId;
        if (params.channelId) data.channelId = params.channelId;

        return sendPushToUser(
          supabase,
          {
            recipientId,
            actorId: params.actorId ?? null,
            category: 'poll',
            title: heading,
            body: summary,
            channelId: 'flick_polls',
            tag: `poll-${params.pollId}`,
            idempotencyKey: `${baseKey}:${recipientId}`,
            data,
          },
          { hasFirebaseAdminCredential: params.hasFirebaseAdminCredential }
        ).catch(() => ({ sent: false, reason: 'error' }));
      })
    );
    for (const r of results) {
      if (r.sent) sentCount += 1;
      else skippedCount += 1;
    }
  }

  return { sentCount, skippedCount };
}

