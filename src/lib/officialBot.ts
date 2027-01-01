/**
 * Shared identity, event types, and message formatters for the Official FLICK CHAT Bot.
 * Every automated system message uses this exact identity and NEVER displays a user's
 * or group owner's personal name as the message sender.
 */

export const OFFICIAL_BOT_NAME = 'FLICK CHAT OFFICIAL';
export const OFFICIAL_BOT_BADGE = 'OFFICIAL BOT';
export const OFFICIAL_BOT_AVATAR_URL = '/assets/flick-official-bot-shark.svg';

export type OfficialBotEventType =
  | 'server_created'
  | 'member_joined'
  | 'member_left'
  | 'member_banned'
  | 'member_unbanned'
  | 'member_boosted'
  | 'shard_plan_gifted'
  | 'shard_plan_activated';

export const ALL_BOT_EVENT_TYPES: readonly OfficialBotEventType[] = [
  'server_created',
  'member_joined',
  'member_left',
  'member_banned',
  'member_unbanned',
  'member_boosted',
  'shard_plan_gifted',
  'shard_plan_activated',
] as const;

export const BOT_EVENT_LABELS: Record<OfficialBotEventType, string> = {
  server_created: 'Server Created',
  member_joined: 'Member Joined',
  member_left: 'Member Left',
  member_banned: 'Member Banned',
  member_unbanned: 'Member Unbanned',
  member_boosted: 'Member Boosted',
  shard_plan_gifted: 'Shard Plan Gifted',
  shard_plan_activated: 'Shard Plan Activated',
};

export interface OfficialBotMetadata {
  botName: string;
  botBadge: string;
  botAvatarUrl: string;
  eventType: OfficialBotEventType;
  targetUserId?: string | null;
  targetUsername?: string | null;
  targetDisplayName?: string | null;
  actorUsername?: string | null;
  serverName?: string | null;
  reason?: string | null;
  planName?: string | null;
  shardsQuantity?: number | null;
  boostCount?: number | null;
  boostLevel?: number | null;
  timestamp: string;
}

export function isOfficialBotMessage(msg: {
  message_type?: string | null;
  is_official_bot?: boolean | null;
  bot_metadata?: Record<string, unknown> | null;
}): boolean {
  return Boolean(msg.is_official_bot || msg.message_type === 'system' || msg.bot_metadata);
}

export function formatOfficialBotEventMessage(
  eventType: OfficialBotEventType,
  params: {
    targetName?: string | null;
    actorName?: string | null;
    serverName?: string | null;
    reason?: string | null;
    boostCount?: number | null;
    boostLevel?: number | null;
    quantity?: number | null;
    planName?: string | null;
    shardsQuantity?: number | null;
  }
): string {
  const target = (params.targetName || '').trim() || 'Member';
  const actor = (params.actorName || '').trim();
  const server = (params.serverName || '').trim() || 'the server';

  switch (eventType) {
    case 'server_created':
      return `Server "${server}" has been created${actor ? ` by ${actor}` : ''}. Welcome to the community!`;
    case 'member_joined':
      return `${target} joined ${server}.`;
    case 'member_left':
      return `${target} left ${server}.`;
    case 'member_banned':
      return `${target} was banned from ${server}${params.reason ? ` — Reason: ${params.reason}` : '.'}`;
    case 'member_unbanned':
      return `${target} was unbanned from ${server}${actor ? ` by ${actor}` : ''}.`;
    case 'member_boosted': {
      const qty = typeof params.quantity === 'number' && params.quantity > 0 ? params.quantity : 1;
      const total = typeof params.boostCount === 'number' ? ` Total boosts: ${params.boostCount}.` : '';
      const level = typeof params.boostLevel === 'number' && params.boostLevel > 0 ? ` Level ${params.boostLevel}.` : '';
      return `${target} boosted ${server} (+${qty}).${total}${level}`.trim();
    }
    case 'shard_plan_gifted': {
      const plan = (params.planName || 'Shards Plan').trim();
      const shards =
        typeof params.shardsQuantity === 'number' && params.shardsQuantity > 0
          ? ` (${params.shardsQuantity.toLocaleString()} Shards)`
          : '';
      return `${target} was gifted ${plan}${shards}${actor ? ` by ${actor}` : ''}.`;
    }
    case 'shard_plan_activated': {
      const plan = (params.planName || 'Shards Plan').trim();
      return `${target} activated ${plan}.`;
    }
  }
}

export function buildOfficialBotMetadata(
  eventType: OfficialBotEventType,
  params: {
    targetUserId?: string | null;
    targetUsername?: string | null;
    targetDisplayName?: string | null;
    actorUsername?: string | null;
    serverName?: string | null;
    reason?: string | null;
    planName?: string | null;
    shardsQuantity?: number | null;
    boostCount?: number | null;
    boostLevel?: number | null;
    timestamp?: string;
  }
): OfficialBotMetadata {
  return {
    botName: OFFICIAL_BOT_NAME,
    botBadge: OFFICIAL_BOT_BADGE,
    botAvatarUrl: OFFICIAL_BOT_AVATAR_URL,
    eventType,
    targetUserId: params.targetUserId ?? null,
    targetUsername: params.targetUsername ?? null,
    targetDisplayName: params.targetDisplayName ?? null,
    actorUsername: params.actorUsername ?? null,
    serverName: params.serverName ?? null,
    reason: params.reason ?? null,
    planName: params.planName ?? null,
    shardsQuantity: params.shardsQuantity ?? null,
    boostCount: params.boostCount ?? null,
    boostLevel: params.boostLevel ?? null,
    timestamp: params.timestamp || new Date().toISOString(),
  };
}
