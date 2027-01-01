import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildOfficialBotMetadata,
  formatOfficialBotEventMessage,
  OFFICIAL_BOT_AVATAR_URL,
  OFFICIAL_BOT_BADGE,
  OFFICIAL_BOT_NAME,
  type OfficialBotEventType,
  type OfficialBotMetadata,
} from '../src/lib/officialBot.ts';

function isMissingBotSchemaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const msg = typeof e.message === 'string' ? e.message.toLowerCase() : '';
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

export interface EmitOfficialBotEventInput {
  eventType: OfficialBotEventType;
  conversationId?: string | null;
  channelId?: string | null;
  actorUserId?: string | null;
  actorUsername?: string | null;
  targetUserId?: string | null;
  targetUsername?: string | null;
  targetDisplayName?: string | null;
  serverName?: string | null;
  reason?: string | null;
  boostCount?: number | null;
  boostLevel?: number | null;
  quantity?: number | null;
  planName?: string | null;
  shardsQuantity?: number | null;
  /** Optional custom rendered content (e.g. from Group Message Settings templates). */
  contentOverride?: string | null;
  /** When true, logs the event & delivery status without inserting a group chat message (e.g. platform-only events). */
  logOnly?: boolean;
  /** Fallback sender UUID required by legacy FK on messages.sender_id; UI never displays this user as the sender. */
  fallbackSenderId?: string | null;
  extraPayload?: Record<string, unknown>;
}

export interface EmitOfficialBotEventResult {
  eventLogId: string | null;
  deliveryLogId: string | null;
  messageId: string | null;
  status: 'sent' | 'failed' | 'logged_only';
  errorReason?: string | null;
  migration058Applied: boolean;
}

export async function insertOfficialBotMessage(
  supabase: SupabaseClient,
  params: {
    conversationId: string;
    channelId?: string | null;
    fallbackSenderId: string;
    content: string;
    eventType: OfficialBotEventType;
    botMetadata: OfficialBotMetadata;
  }
): Promise<{ messageId: string | null; error: string | null }> {
  const baseRow: Record<string, unknown> = {
    conversation_id: params.conversationId,
    sender_id: params.fallbackSenderId,
    content: params.content,
    message_type: 'system',
    ...(params.channelId ? { channel_id: params.channelId } : {}),
  };

  const fullRow: Record<string, unknown> = {
    ...baseRow,
    is_official_bot: true,
    bot_event_type: params.eventType,
    bot_metadata: params.botMetadata,
  };

  let res = await supabase.from('messages').insert(fullRow).select('id').single();
  if (res.error && isMissingBotSchemaError(res.error)) {
    res = await supabase.from('messages').insert(baseRow).select('id').single();
  }
  if (res.error) {
    return { messageId: null, error: res.error.message || 'Failed to insert official bot message.' };
  }
  const id = res.data && typeof res.data.id === 'string' ? res.data.id : null;
  return { messageId: id, error: null };
}

export async function emitOfficialBotEvent(
  supabase: SupabaseClient,
  input: EmitOfficialBotEventInput
): Promise<EmitOfficialBotEventResult> {
  const timestamp = new Date().toISOString();
  const targetLabel = (input.targetDisplayName || input.targetUsername || '').trim() || 'Member';
  const content =
    (input.contentOverride && input.contentOverride.trim()) ||
    formatOfficialBotEventMessage(input.eventType, {
      targetName: targetLabel,
      actorName: input.actorUsername,
      serverName: input.serverName,
      reason: input.reason,
      boostCount: input.boostCount,
      boostLevel: input.boostLevel,
      quantity: input.quantity,
      planName: input.planName,
      shardsQuantity: input.shardsQuantity,
    });

  const botMetadata = buildOfficialBotMetadata(input.eventType, {
    targetUserId: input.targetUserId ?? null,
    targetUsername: input.targetUsername ?? null,
    targetDisplayName: input.targetDisplayName ?? null,
    actorUsername: input.actorUsername ?? null,
    serverName: input.serverName ?? null,
    reason: input.reason ?? null,
    planName: input.planName ?? null,
    shardsQuantity: input.shardsQuantity ?? null,
    boostCount: input.boostCount ?? null,
    boostLevel: input.boostLevel ?? null,
    timestamp,
  });

  const eventPayload: Record<string, unknown> = {
    botName: OFFICIAL_BOT_NAME,
    botBadge: OFFICIAL_BOT_BADGE,
    botAvatarUrl: OFFICIAL_BOT_AVATAR_URL,
    serverName: input.serverName ?? null,
    actorUsername: input.actorUsername ?? null,
    reason: input.reason ?? null,
    planName: input.planName ?? null,
    shardsQuantity: input.shardsQuantity ?? null,
    boostCount: input.boostCount ?? null,
    boostLevel: input.boostLevel ?? null,
    quantity: input.quantity ?? null,
    ...(input.extraPayload ?? {}),
  };

  let migration058Applied = true;
  let eventLogId: string | null = null;
  let deliveryLogId: string | null = null;

  // 1. Always try to persist immutable event log
  try {
    const evRes = await supabase
      .from('bot_event_logs')
      .insert({
        event_type: input.eventType,
        conversation_id: input.conversationId ?? null,
        channel_id: input.channelId ?? null,
        actor_user_id: input.actorUserId ?? null,
        target_user_id: input.targetUserId ?? null,
        target_username: input.targetUsername ?? input.targetDisplayName ?? null,
        payload: eventPayload,
        created_at: timestamp,
      })
      .select('id')
      .single();

    if (evRes.error) {
      if (isMissingBotSchemaError(evRes.error)) {
        migration058Applied = false;
      }
    } else if (evRes.data?.id) {
      eventLogId = String(evRes.data.id);
    }
  } catch {
    migration058Applied = false;
  }

  // 2. Platform-only events (no target conversation/channel) record event + delivery summary
  const shouldSkipMessage =
    Boolean(input.logOnly) || !input.conversationId || !input.fallbackSenderId;
  if (shouldSkipMessage) {
    if (migration058Applied) {
      try {
        const delRes = await supabase
          .from('bot_delivery_logs')
          .insert({
            event_log_id: eventLogId,
            conversation_id: input.conversationId ?? null,
            channel_id: input.channelId ?? null,
            message_id: null,
            event_type: input.eventType,
            status: 'sent',
            attempt_count: 1,
            content,
            error_reason: null,
            bot_metadata: botMetadata,
            last_attempt_at: timestamp,
            created_at: timestamp,
          })
          .select('id')
          .single();
        if (!delRes.error && delRes.data?.id) {
          deliveryLogId = String(delRes.data.id);
        }
      } catch {
        // Non-fatal
      }
    }
    return {
      eventLogId,
      deliveryLogId,
      messageId: null,
      status: 'logged_only',
      migration058Applied,
    };
  }

  // 3. Deliver the Official Bot message into the server channel
  const insertResult = await insertOfficialBotMessage(supabase, {
    conversationId: input.conversationId!,
    channelId: input.channelId ?? null,
    fallbackSenderId: input.fallbackSenderId!,
    content,
    eventType: input.eventType,
    botMetadata,
  });

  const deliveryStatus: 'sent' | 'failed' = insertResult.error ? 'failed' : 'sent';

  if (migration058Applied) {
    try {
      const delRes = await supabase
        .from('bot_delivery_logs')
        .insert({
          event_log_id: eventLogId,
          conversation_id: input.conversationId ?? null,
          channel_id: input.channelId ?? null,
          message_id: insertResult.messageId,
          event_type: input.eventType,
          status: deliveryStatus,
          attempt_count: 1,
          content,
          error_reason: insertResult.error,
          bot_metadata: botMetadata,
          last_attempt_at: timestamp,
          created_at: timestamp,
        })
        .select('id')
        .single();
      if (!delRes.error && delRes.data?.id) {
        deliveryLogId = String(delRes.data.id);
      }
    } catch {
      // Non-fatal
    }
  }

  return {
    eventLogId,
    deliveryLogId,
    messageId: insertResult.messageId,
    status: deliveryStatus,
    errorReason: insertResult.error,
    migration058Applied,
  };
}

export async function listBotEventLogs(
  supabase: SupabaseClient,
  filters: { eventType?: string; groupId?: string; limit?: number; offset?: number }
): Promise<{ logs: any[]; total: number; migration058Applied: boolean; error?: string }> {
  const limit = Math.max(1, Math.min(200, Math.floor(filters.limit ?? 50)));
  const offset = Math.max(0, Math.floor(filters.offset ?? 0));

  let query = supabase
    .from('bot_event_logs')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (filters.eventType && filters.eventType !== 'all') {
    query = query.eq('event_type', filters.eventType);
  }
  if (filters.groupId && filters.groupId !== 'all') {
    query = query.eq('conversation_id', filters.groupId);
  }

  const res = await query;
  if (res.error) {
    if (isMissingBotSchemaError(res.error)) {
      return { logs: [], total: 0, migration058Applied: false };
    }
    return { logs: [], total: 0, migration058Applied: true, error: res.error.message };
  }

  return {
    logs: res.data ?? [],
    total: typeof res.count === 'number' ? res.count : (res.data?.length ?? 0),
    migration058Applied: true,
  };
}

export async function listBotDeliveryLogs(
  supabase: SupabaseClient,
  filters: {
    eventType?: string;
    groupId?: string;
    status?: string;
    limit?: number;
    offset?: number;
  }
): Promise<{ logs: any[]; total: number; migration058Applied: boolean; error?: string }> {
  const limit = Math.max(1, Math.min(200, Math.floor(filters.limit ?? 50)));
  const offset = Math.max(0, Math.floor(filters.offset ?? 0));

  let query = supabase
    .from('bot_delivery_logs')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (filters.eventType && filters.eventType !== 'all') {
    query = query.eq('event_type', filters.eventType);
  }
  if (filters.groupId && filters.groupId !== 'all') {
    query = query.eq('conversation_id', filters.groupId);
  }
  if (filters.status && filters.status !== 'all') {
    query = query.eq('status', filters.status);
  }

  const res = await query;
  if (res.error) {
    if (isMissingBotSchemaError(res.error)) {
      return { logs: [], total: 0, migration058Applied: false };
    }
    return { logs: [], total: 0, migration058Applied: true, error: res.error.message };
  }

  return {
    logs: res.data ?? [],
    total: typeof res.count === 'number' ? res.count : (res.data?.length ?? 0),
    migration058Applied: true,
  };
}

export async function retryFailedBotDelivery(
  supabase: SupabaseClient,
  deliveryLogId: string,
  fallbackActorId: string | null
): Promise<{ ok: boolean; statusCode?: number; error?: string; delivery?: any }> {
  const { data: row, error: fetchErr } = await supabase
    .from('bot_delivery_logs')
    .select('*')
    .eq('id', deliveryLogId)
    .maybeSingle();

  if (fetchErr) {
    if (isMissingBotSchemaError(fetchErr)) {
      return { ok: false, statusCode: 503, error: 'Apply Migration 058 first.' };
    }
    return { ok: false, statusCode: 500, error: fetchErr.message };
  }
  if (!row) {
    return { ok: false, statusCode: 404, error: 'Delivery log not found.' };
  }
  if (row.status === 'sent' && row.message_id) {
    return { ok: false, statusCode: 409, error: 'This message was already delivered successfully.' };
  }
  if (row.status === 'retrying') {
    return { ok: false, statusCode: 409, error: 'A retry is already in progress for this delivery.' };
  }
  if (!row.conversation_id) {
    return { ok: false, statusCode: 400, error: 'This delivery log has no target server conversation.' };
  }

  const nextAttemptCount = Number(row.attempt_count ?? 0) + 1;
  const nowIso = new Date().toISOString();

  // Atomically claim the failed delivery for retry to prevent duplicate concurrent sends
  const claimRes = await supabase
    .from('bot_delivery_logs')
    .update({ status: 'retrying', attempt_count: nextAttemptCount, last_attempt_at: nowIso })
    .eq('id', deliveryLogId)
    .eq('status', 'failed')
    .select('id')
    .maybeSingle();

  if (claimRes.error) {
    return { ok: false, statusCode: 500, error: claimRes.error.message };
  }
  if (!claimRes.data) {
    return { ok: false, statusCode: 409, error: 'Delivery cannot be retried right now (already sent or retrying).' };
  }

  // Pick a valid sender FK UUID from metadata or actor (UI always displays FLICK CHAT OFFICIAL)
  const meta = (row.bot_metadata && typeof row.bot_metadata === 'object' ? row.bot_metadata : {}) as OfficialBotMetadata;
  let senderId =
    (typeof meta.targetUserId === 'string' && meta.targetUserId) ||
    fallbackActorId ||
    null;

  if (!senderId) {
    const { data: conv } = await supabase
      .from('conversations')
      .select('created_by')
      .eq('id', row.conversation_id)
      .maybeSingle();
    senderId = conv?.created_by ? String(conv.created_by) : null;
  }

  if (!senderId) {
    const errMsg = 'Unable to resolve valid delivery sender account reference.';
    const { data: updated } = await supabase
      .from('bot_delivery_logs')
      .update({ status: 'failed', error_reason: errMsg, last_attempt_at: new Date().toISOString() })
      .eq('id', deliveryLogId)
      .select('*')
      .single();
    return { ok: false, statusCode: 400, error: errMsg, delivery: updated };
  }

  const insertResult = await insertOfficialBotMessage(supabase, {
    conversationId: String(row.conversation_id),
    channelId: row.channel_id ? String(row.channel_id) : null,
    fallbackSenderId: senderId,
    content: String(row.content || ''),
    eventType: row.event_type as OfficialBotEventType,
    botMetadata: {
      ...meta,
      botName: OFFICIAL_BOT_NAME,
      botBadge: OFFICIAL_BOT_BADGE,
      botAvatarUrl: OFFICIAL_BOT_AVATAR_URL,
      eventType: row.event_type as OfficialBotEventType,
      timestamp: meta.timestamp || nowIso,
    },
  });

  const finalStatus = insertResult.error ? 'failed' : 'sent';
  const { data: updated } = await supabase
    .from('bot_delivery_logs')
    .update({
      status: finalStatus,
      message_id: insertResult.messageId,
      error_reason: insertResult.error,
      last_attempt_at: new Date().toISOString(),
    })
    .eq('id', deliveryLogId)
    .select('*')
    .single();

  if (insertResult.error) {
    return {
      ok: false,
      statusCode: 500,
      error: insertResult.error,
      delivery: updated,
    };
  }

  return { ok: true, delivery: updated };
}
