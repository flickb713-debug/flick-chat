import React from 'react';
import { ShieldCheck } from 'lucide-react';
import {
  BOT_EVENT_LABELS,
  OFFICIAL_BOT_AVATAR_URL,
  OFFICIAL_BOT_BADGE,
  OFFICIAL_BOT_NAME,
  type OfficialBotEventType,
  type OfficialBotMetadata,
} from '../lib/officialBot';

export const OfficialBotAvatar: React.FC<{ size?: 'sm' | 'md' | 'lg'; className?: string }> = ({
  size = 'sm',
  className = '',
}) => {
  const dims =
    size === 'lg' ? 'w-11 h-11 rounded-2xl' : size === 'md' ? 'w-9 h-9 rounded-xl' : 'w-8 h-8 rounded-xl';
  return (
    <div
      className={`relative ${dims} shrink-0 overflow-hidden bg-gradient-to-br from-[#1A1A20] via-[#101014] to-[#060608] border border-white/20 ring-1 ring-inset ring-red-500/20 flex items-center justify-center ${className}`}
      aria-label={OFFICIAL_BOT_NAME}
    >
      <img
        src={OFFICIAL_BOT_AVATAR_URL}
        alt={OFFICIAL_BOT_NAME}
        className="w-full h-full object-cover"
      />
    </div>
  );
};

interface OfficialBotMessageCardProps {
  messageId: string;
  content: string;
  createdAt?: string | null;
  eventType?: OfficialBotEventType | string | null;
  metadata?: OfficialBotMetadata | Record<string, unknown> | null;
}

function formatBotTimestamp(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getEventAccent(eventType?: string | null): string {
  switch (eventType) {
    case 'member_banned':
      return 'border-l-red-500/80';
    case 'member_boosted':
    case 'shard_plan_gifted':
    case 'shard_plan_activated':
      return 'border-l-purple-400/80';
    case 'member_unbanned':
    case 'member_joined':
    case 'server_created':
      return 'border-l-emerald-400/80';
    case 'member_left':
      return 'border-l-amber-400/70';
    default:
      return 'border-l-white/40';
  }
}

/**
 * Consistent official system message card rendered for ALL automated FLICK CHAT events.
 * Always displays FLICK CHAT OFFICIAL + shark avatar + OFFICIAL BOT badge.
 * Never renders a group owner's or member's personal display name as the sender.
 */
export const OfficialBotMessageCard: React.FC<OfficialBotMessageCardProps> = ({
  messageId,
  content,
  createdAt,
  eventType,
  metadata,
}) => {
  const resolvedEventType =
    (typeof metadata?.eventType === 'string' && metadata.eventType) || eventType || null;
  const eventLabel =
    resolvedEventType && resolvedEventType in BOT_EVENT_LABELS
      ? BOT_EVENT_LABELS[resolvedEventType as OfficialBotEventType]
      : null;
  const tsLabel = formatBotTimestamp(
    (typeof metadata?.timestamp === 'string' && metadata.timestamp) || createdAt
  );

  return (
    <div
      data-message-id={messageId}
      data-official-bot="true"
      data-bot-event={resolvedEventType || 'system'}
      className="flex items-start gap-2.5 py-1.5"
    >
      <OfficialBotAvatar size="sm" />
      <div
        className={`min-w-0 flex-1 rounded-2xl rounded-tl-sm bg-[#0D0D11] border border-white/15 border-l-2 ${getEventAccent(
          resolvedEventType
        )} px-3.5 py-2.5 space-y-1`}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-extrabold tracking-wide text-white">
            {OFFICIAL_BOT_NAME}
          </span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white text-black text-[9px] font-black uppercase tracking-wider leading-none">
            <ShieldCheck className="w-2.5 h-2.5" aria-hidden="true" />
            {OFFICIAL_BOT_BADGE}
          </span>
          {eventLabel && (
            <span className="text-[10px] font-semibold text-white/55">· {eventLabel}</span>
          )}
          {tsLabel && (
            <span className="ml-auto text-[10px] font-mono-tabular text-white/45">{tsLabel}</span>
          )}
        </div>
        <p className="text-xs leading-relaxed text-white/90 whitespace-pre-wrap break-words">
          {content}
        </p>
      </div>
    </div>
  );
};
