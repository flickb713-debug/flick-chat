import type { Message, MessageDeliveryStatus, Profile } from '../types/flick';

export function generateClientNonce(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `nonce_${crypto.randomUUID()}`;
  }
  return `nonce_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function deriveMessageDeliveryStatus(
  msg: Message,
  currentUserId: string
): MessageDeliveryStatus {
  if (msg.deliveryStatus === 'sending' || msg.deliveryStatus === 'failed') {
    return msg.deliveryStatus;
  }
  if (msg.sender_id !== currentUserId) {
    return 'delivered';
  }
  const hasOtherRead = (msg.reads ?? []).some((r) => r.user_id !== currentUserId);
  if (hasOtherRead) return 'read';
  if (msg.deliveryStatus === 'read') return 'read';
  if (msg.deliveryStatus === 'delivered' || (!msg.id.startsWith('optimistic:') && msg.id.length > 0)) {
    return 'delivered';
  }
  return 'sent';
}

function compareMessagesAsc(a: Message, b: Message): number {
  const ta = Date.parse(a.created_at) || 0;
  const tb = Date.parse(b.created_at) || 0;
  if (ta !== tb) return ta - tb;
  // Keep optimistic tail cleanly ordered if timestamps tie
  if (a.id.startsWith('optimistic:') && !b.id.startsWith('optimistic:')) return 1;
  if (!a.id.startsWith('optimistic:') && b.id.startsWith('optimistic:')) return -1;
  return a.id.localeCompare(b.id);
}

/**
 * Merges a single incoming/confirmed/realtime message into an existing sorted list:
 * - Deduplicates by exact `id` OR matching `clientNonce` / `client_nonce`.
 * - Replaces optimistic pending entries seamlessly without UI flicker.
 * - Preserves locally attached `sender` or `reply_to` metadata when Realtime payload lacks joins.
 */
export function mergeMessageRealtime(
  existing: Message[],
  incoming: Message,
  currentUserId: string
): Message[] {
  const incomingNonce = incoming.clientNonce || incoming.client_nonce || null;
  const next = [...existing];
  const matchIdx = next.findIndex((m) => {
    if (m.id === incoming.id) return true;
    const mNonce = m.clientNonce || m.client_nonce || null;
    if (incomingNonce && mNonce && mNonce === incomingNonce) return true;
    return false;
  });

  if (matchIdx >= 0) {
    const prev = next[matchIdx];
    const merged: Message = {
      ...prev,
      ...incoming,
      sender: incoming.sender ?? prev.sender,
      reply_to: incoming.reply_to ?? prev.reply_to,
      reactions: incoming.reactions ?? prev.reactions,
      reads: incoming.reads ?? prev.reads,
      clientNonce: incomingNonce || prev.clientNonce || prev.client_nonce || null,
      deliveryStatus: incoming.id.startsWith('optimistic:')
        ? incoming.deliveryStatus ?? prev.deliveryStatus
        : deriveMessageDeliveryStatus(incoming, currentUserId),
      errorMessage: null,
    };
    next[matchIdx] = merged;
    return next.sort(compareMessagesAsc);
  }

  const inserted: Message = {
    ...incoming,
    clientNonce: incomingNonce,
    deliveryStatus: incoming.id.startsWith('optimistic:')
      ? incoming.deliveryStatus ?? 'sending'
      : deriveMessageDeliveryStatus(incoming, currentUserId),
  };
  next.push(inserted);
  return next.sort(compareMessagesAsc);
}

export function mergeMessagesGapRecovery(
  existing: Message[],
  missedMessages: Message[],
  currentUserId: string
): Message[] {
  let acc = existing;
  for (const m of missedMessages) {
    acc = mergeMessageRealtime(acc, m, currentUserId);
  }
  return acc;
}

export function buildOptimisticMessage(params: {
  conversationId: string;
  channelId?: string | null;
  senderId: string;
  senderProfile?: Profile;
  content: string;
  messageType: Message['message_type'];
  replyTo?: Message | null;
  attachmentName?: string | null;
  attachmentMime?: string | null;
  attachmentSize?: number | null;
  attachmentPreviewUrl?: string | null;
  clientNonce?: string;
}): Message {
  const nonce = params.clientNonce || generateClientNonce();
  const nowIso = new Date().toISOString();
  return {
    id: `optimistic:${nonce}`,
    conversation_id: params.conversationId,
    channel_id: params.channelId ?? null,
    sender_id: params.senderId,
    content: params.content,
    message_type: params.messageType,
    attachment_url: params.attachmentPreviewUrl ?? null,
    attachment_storage_ref: null,
    attachment_name: params.attachmentName ?? null,
    attachment_mime: params.attachmentMime ?? null,
    attachment_size: params.attachmentSize ?? null,
    reply_to_id: params.replyTo?.id ?? null,
    reply_to: params.replyTo ?? null,
    edited_at: null,
    deleted_at: null,
    created_at: nowIso,
    clientNonce: nonce,
    client_nonce: nonce,
    deliveryStatus: 'sending',
    errorMessage: null,
    sender: params.senderProfile,
    reactions: [],
    reads: [],
  };
}

export interface QueuedMessageTask {
  nonce: string;
  conversationId: string;
  channelId?: string | null;
  content: string;
  messageType: Message['message_type'];
  replyToId?: string | null;
  createdAt: number;
}

export class OfflineSendQueue {
  private items: QueuedMessageTask[] = [];
  private flushing = false;

  enqueue(task: QueuedMessageTask): void {
    if (this.items.some((t) => t.nonce === task.nonce)) return;
    this.items.push(task);
    if (this.items.length > 50) {
      this.items.shift();
    }
  }

  remove(nonce: string): void {
    this.items = this.items.filter((t) => t.nonce !== nonce);
  }

  list(conversationId?: string): QueuedMessageTask[] {
    if (!conversationId) return [...this.items];
    return this.items.filter((t) => t.conversationId === conversationId);
  }

  get size(): number {
    return this.items.length;
  }

  async flush(sender: (task: QueuedMessageTask) => Promise<boolean>): Promise<number> {
    if (this.flushing || this.items.length === 0) return 0;
    this.flushing = true;
    let sentCount = 0;
    try {
      const snapshot = [...this.items];
      for (const task of snapshot) {
        try {
          const ok = await sender(task);
          if (ok) {
            this.remove(task.nonce);
            sentCount += 1;
          }
        } catch {
          // Stop flushing further items when network is still failing
          break;
        }
      }
      return sentCount;
    } finally {
      this.flushing = false;
    }
  }
}
