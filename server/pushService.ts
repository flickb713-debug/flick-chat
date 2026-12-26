import type { SupabaseClient } from '@supabase/supabase-js';
import { getApps as getAdminApps } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';

export type PushCategory = 'dm_message' | 'group_invite' | 'incoming_call' | 'friend_request' | 'system';

export interface SendPushInput {
  recipientId: string;
  actorId?: string | null;
  category: PushCategory;
  title: string;
  body: string;
  channelId: 'flick_calls_incoming' | 'flick_messages' | 'flick_invites' | 'flick_general';
  tag?: string;
  data: Record<string, string>;
}

export interface SendPushResult {
  sent: boolean;
  reason: string;
  messageId?: string;
}

export function isPushNotificationPrefEnabled(
  prefs: Record<string, unknown> | null | undefined,
  category: PushCategory
): boolean {
  if (!prefs || typeof prefs !== 'object') return true;
  if (category === 'dm_message') return prefs.messages !== false;
  if (category === 'group_invite') return prefs.group_invites !== false;
  if (category === 'friend_request') return prefs.friend_requests !== false;
  if (category === 'incoming_call') return prefs.calls !== false;
  if (category === 'system') return prefs.system !== false;
  return true;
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

  const token = typeof recipient.push_token === 'string' ? recipient.push_token.trim() : '';
  if (!token) {
    return { sent: false, reason: 'no_push_token' };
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

  const isCall = input.category === 'incoming_call';
  const stringData: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.data)) {
    if (v !== undefined && v !== null) {
      stringData[k] = String(v);
    }
  }
  stringData.category = input.category;

  try {
    const messaging = getMessaging();
    const messageId = await messaging.send({
      token,
      notification: {
        title: input.title.slice(0, 120),
        body: input.body.slice(0, 220),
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
          defaultSound: true,
          defaultVibrateTimings: true,
          clickAction: isCall ? 'FLICK_INCOMING_CALL' : undefined,
        },
      },
      webpush: {
        headers: {
          Urgency: isCall ? 'high' : 'normal',
        },
        notification: {
          title: input.title.slice(0, 120),
          body: input.body.slice(0, 220),
          tag: input.tag,
          requireInteraction: isCall,
        },
      },
    });
    return { sent: true, reason: 'ok', messageId };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'fcm_send_failed';
    // Clear definitively invalid/unregistered tokens so we don't keep failing repeatedly
    if (
      msg.includes('registration-token-not-registered') ||
      msg.includes('invalid-registration-token') ||
      msg.includes('Requested entity was not found')
    ) {
      await supabase
        .from('profiles')
        .update({ push_token: null })
        .eq('id', input.recipientId)
        .eq('push_token', token)
        .then(() => undefined, () => undefined);
    }
    return { sent: false, reason: msg };
  }
}
