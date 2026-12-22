import type { Conversation, Message } from '../types/flick';

export interface MessageSeenState {
  seen: boolean;
  seenCount: number;
  expectedCount: number;
  seenAt: string | null;
}

/**
 * Computes the accurate per-message read-receipt ("Seen") state for an outgoing message.
 *
 * - Never marks incoming, deleted, or system messages as Seen.
 * - Never counts the sender's own read row as Seen.
 * - For DMs: requires the actual recipient (when member IDs are known) to have a read row for this message.
 * - For group chats: requires ALL other conversation members to have a read row for this message
 *   so a message is never falsely marked as Seen when only a subset of members viewed it.
 */
export function computeMessageSeenState(
  msg: Pick<Message, 'sender_id' | 'deleted_at' | 'message_type' | 'reads'> & {
    created_at?: string;
  },
  currentUserId: string,
  conversation: Pick<Conversation, 'type' | 'members'>
): MessageSeenState {
  if (
    !currentUserId ||
    msg.sender_id !== currentUserId ||
    Boolean(msg.deleted_at) ||
    msg.message_type === 'system'
  ) {
    return { seen: false, seenCount: 0, expectedCount: 0, seenAt: null };
  }

  const readsByUser = new Map<string, string>();
  for (const r of msg.reads ?? []) {
    if (!r || !r.user_id || r.user_id === currentUserId || r.user_id === msg.sender_id) {
      continue;
    }
    const existing = readsByUser.get(r.user_id);
    if (!existing || (r.read_at && r.read_at > existing)) {
      readsByUser.set(r.user_id, r.read_at || '');
    }
  }

  const otherMemberIds = Array.from(
    new Set(
      (conversation.members ?? [])
        .map((m) => m.user_id)
        .filter((id) => Boolean(id) && id !== currentUserId)
    )
  );

  if (conversation.type === 'group') {
    if (otherMemberIds.length === 0) {
      return { seen: false, seenCount: 0, expectedCount: 0, seenAt: null };
    }
    let seenCount = 0;
    let latestReadAt: string | null = null;
    for (const memberId of otherMemberIds) {
      if (readsByUser.has(memberId)) {
        seenCount += 1;
        const ts = readsByUser.get(memberId);
        if (ts && (!latestReadAt || ts > latestReadAt)) {
          latestReadAt = ts;
        }
      }
    }
    return {
      seen: seenCount >= otherMemberIds.length,
      seenCount,
      expectedCount: otherMemberIds.length,
      seenAt: seenCount >= otherMemberIds.length ? latestReadAt : null,
    };
  }

  // Direct message (1:1)
  if (otherMemberIds.length > 0) {
    const recipientId = otherMemberIds[0]!;
    if (readsByUser.has(recipientId)) {
      return {
        seen: true,
        seenCount: 1,
        expectedCount: 1,
        seenAt: readsByUser.get(recipientId) || null,
      };
    }

    // Fallback to peer's conversation_members.last_read_at when per-message read rows
    // were missed or blocked on an older client. Strictly requires last_read_at > created_at
    // so unread or same-timestamp messages are never falsely marked Seen.
    const recipientMember = (conversation.members ?? []).find((m) => m.user_id === recipientId);
    const lastReadAt = recipientMember?.last_read_at;
    if (lastReadAt && msg.created_at) {
      const readMs = Date.parse(lastReadAt);
      const createdMs = Date.parse(msg.created_at);
      if (Number.isFinite(readMs) && Number.isFinite(createdMs) && readMs > createdMs) {
        return {
          seen: true,
          seenCount: 1,
          expectedCount: 1,
          seenAt: lastReadAt,
        };
      }
    }

    return { seen: false, seenCount: 0, expectedCount: 1, seenAt: null };
  }

  // Fallback only if conversation.members was omitted in a lightweight caller
  if (readsByUser.size === 0) {
    return { seen: false, seenCount: 0, expectedCount: 1, seenAt: null };
  }
  const latestReadAt = Array.from(readsByUser.values()).sort().pop() || null;
  return { seen: true, seenCount: 1, expectedCount: 1, seenAt: latestReadAt };
}

/**
 * Merges a real-time message_reads row into a message array without duplicating readers.
 * Returns the original array reference when the message isn't present in this list.
 */
export function mergeMessageReadReceipt(
  messages: Message[],
  receipt: { message_id: string; user_id: string; read_at: string }
): Message[] {
  const idx = messages.findIndex((m) => m.id === receipt.message_id);
  if (idx === -1) return messages;
  const target = messages[idx]!;
  if (target.sender_id === receipt.user_id) return messages;

  const existingReads = target.reads ?? [];
  const existingIdx = existingReads.findIndex((r) => r.user_id === receipt.user_id);
  if (existingIdx !== -1 && existingReads[existingIdx]!.read_at === receipt.read_at) {
    return messages;
  }

  const nextReads =
    existingIdx === -1
      ? [...existingReads, receipt]
      : existingReads.map((r, i) => (i === existingIdx ? receipt : r));

  const next = messages.slice();
  next[idx] = { ...target, reads: nextReads };
  return next;
}
