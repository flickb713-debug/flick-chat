import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import {
  ALL_BOT_EVENT_TYPES,
  BOT_EVENT_LABELS,
  OFFICIAL_BOT_BADGE,
  OFFICIAL_BOT_NAME,
  type OfficialBotEventType,
} from '../../lib/officialBot';
import * as ownerApi from '../../services/ownerApi';
import { OfficialBotAvatar } from '../OfficialBotMessageCard';

const CARD = 'rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5';
const INNER_CARD = 'rounded-[18px] bg-[#111111] border border-white/30 p-3.5';
const SELECT_CLS =
  'min-h-[40px] px-3 rounded-[14px] bg-[#000000] border border-white/45 focus:border-white text-xs text-white focus:outline-none';
const BTN_PRIMARY =
  'min-h-[38px] px-3.5 rounded-[14px] bg-white text-black font-bold text-xs uppercase tracking-wider hover:bg-[#E5E5E5] transition cursor-pointer disabled:opacity-45';
const BTN_OUTLINE =
  'min-h-[38px] px-3.5 rounded-[14px] bg-[#0B0B0B] border border-white/60 text-white font-semibold text-xs hover:bg-white/10 transition cursor-pointer disabled:opacity-45';

function fmtDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

function getEventLabel(type?: string | null): string {
  if (type && type in BOT_EVENT_LABELS) {
    return BOT_EVENT_LABELS[type as OfficialBotEventType];
  }
  return type || 'Unknown Event';
}

interface OwnerBotActivitySectionProps {
  groups?: Array<{ id: string; name?: string | null }>;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
}

export const OwnerBotActivitySection: React.FC<OwnerBotActivitySectionProps> = ({
  groups = [],
  onToast,
  onError,
}) => {
  const [tab, setTab] = useState<'events' | 'deliveries'>('events');
  const [eventTypeFilter, setEventTypeFilter] = useState<string>('all');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const [events, setEvents] = useState<any[]>([]);
  const [eventsTotal, setEventsTotal] = useState(0);
  const [deliveries, setDeliveries] = useState<any[]>([]);
  const [deliveriesTotal, setDeliveriesTotal] = useState(0);
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [evRes, delRes] = await Promise.all([
        ownerApi.fetchOwnerBotEvents({
          eventType: eventTypeFilter,
          groupId: groupFilter,
          limit: 60,
        }),
        ownerApi.fetchOwnerBotDeliveries({
          eventType: eventTypeFilter,
          groupId: groupFilter,
          status: statusFilter,
          limit: 60,
        }),
      ]);
      setEvents(Array.isArray(evRes.events) ? evRes.events : []);
      setEventsTotal(Number(evRes.total ?? 0));
      setDeliveries(Array.isArray(delRes.deliveries) ? delRes.deliveries : []);
      setDeliveriesTotal(Number(delRes.total ?? 0));
      setMigrationMissing(
        evRes.migration058Applied === false || delRes.migration058Applied === false
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to load Official Bot logs.');
    } finally {
      setLoading(false);
    }
  }, [eventTypeFilter, groupFilter, statusFilter, onError]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const groupNameMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups) {
      if (g?.id) map.set(g.id, g.name || g.id.slice(0, 8));
    }
    return map;
  }, [groups]);

  const handleRetry = async (deliveryId: string) => {
    if (retryingId) return;
    setRetryingId(deliveryId);
    try {
      await ownerApi.retryOwnerBotDelivery(deliveryId);
      onToast('Official bot message retried and delivered.');
      await loadData();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Retry failed.');
      await loadData();
    } finally {
      setRetryingId(null);
    }
  };

  const failedCount = deliveries.filter((d) => d.status === 'failed').length;

  return (
    <div className={`${CARD} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <OfficialBotAvatar size="md" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-bold uppercase tracking-tight">
                Official Bot Activity
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white text-black text-[10px] font-black uppercase tracking-wider">
                <ShieldCheck className="w-3 h-3" />
                {OFFICIAL_BOT_BADGE}
              </span>
            </div>
            <p className="text-xs text-[#DADADA]">
              {OFFICIAL_BOT_NAME} · Separate event audit trail and message delivery diagnostics.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className={`${BTN_OUTLINE} inline-flex items-center gap-1.5`}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {migrationMissing && (
        <div className="rounded-2xl border border-amber-400/50 bg-amber-500/10 p-3.5 flex items-start gap-2.5 text-xs text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Migration 058 is not applied yet.</p>
            <p className="text-amber-100/80">
              Run <code className="font-mono">supabase/migrations/058_official_bot_and_shard_ban_scope.sql</code> in Supabase SQL Editor to enable persistent bot logs and delivery retries.
            </p>
          </div>
        </div>
      )}

      {/* Tabs: Separate Event Logs & Message Delivery Logs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setTab('events')}
          className={tab === 'events' ? BTN_PRIMARY : BTN_OUTLINE}
        >
          Event Logs ({eventsTotal})
        </button>
        <button
          type="button"
          onClick={() => setTab('deliveries')}
          className={tab === 'deliveries' ? BTN_PRIMARY : BTN_OUTLINE}
        >
          Message Delivery Logs ({deliveriesTotal})
          {failedCount > 0 ? ` · ${failedCount} Failed` : ''}
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <select
          aria-label="Filter by event type"
          value={eventTypeFilter}
          onChange={(e) => setEventTypeFilter(e.target.value)}
          className={SELECT_CLS}
        >
          <option value="all">All Event Types</option>
          {ALL_BOT_EVENT_TYPES.map((ev) => (
            <option key={ev} value={ev}>
              {BOT_EVENT_LABELS[ev]}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by server"
          value={groupFilter}
          onChange={(e) => setGroupFilter(e.target.value)}
          className={SELECT_CLS}
        >
          <option value="all">All Servers</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name || g.id.slice(0, 8)}
            </option>
          ))}
        </select>

        {tab === 'deliveries' && (
          <select
            aria-label="Filter by delivery status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className={SELECT_CLS}
          >
            <option value="all">All Statuses</option>
            <option value="sent">Sent</option>
            <option value="failed">Failed</option>
            <option value="retrying">Retrying</option>
          </select>
        )}
      </div>

      {loading && events.length === 0 && deliveries.length === 0 ? (
        <div className="py-8 text-center text-xs text-[#BDBDBD]">Loading bot activity logs...</div>
      ) : tab === 'events' ? (
        events.length === 0 ? (
          <div className={`${INNER_CARD} text-center py-8 space-y-2`}>
            <Bot className="w-6 h-6 mx-auto text-white/50" />
            <p className="text-xs text-[#DADADA]">No bot events match the selected filters.</p>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
            {events.map((ev) => {
              const serverName =
                (ev.payload && typeof ev.payload.serverName === 'string' && ev.payload.serverName) ||
                (ev.conversation_id ? groupNameMap.get(ev.conversation_id) || ev.conversation_id.slice(0, 8) : 'Platform');
              return (
                <div key={ev.id} className={`${INNER_CARD} space-y-1.5 text-xs`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-md bg-white text-black font-bold text-[10px] uppercase">
                        {getEventLabel(ev.event_type)}
                      </span>
                      <span className="text-white/90 font-semibold">{serverName}</span>
                      {ev.channel_id && (
                        <span className="text-[10px] font-mono text-[#BDBDBD]">
                          #{String(ev.channel_id).slice(0, 8)}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] font-mono text-[#BDBDBD] inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {fmtDate(ev.created_at)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#DADADA]">
                    <span>
                      Target: <strong className="text-white">{ev.target_username || ev.target_user_id || '—'}</strong>
                    </span>
                    {ev.actor_user_id && (
                      <span>
                        Actor: <code className="font-mono text-white/80">{String(ev.actor_user_id).slice(0, 8)}</code>
                      </span>
                    )}
                    {ev.payload?.reason && (
                      <span>
                        Reason: <strong className="text-white">{String(ev.payload.reason)}</strong>
                      </span>
                    )}
                    {ev.payload?.planName && (
                      <span>
                        Plan: <strong className="text-white">{String(ev.payload.planName)}</strong>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : deliveries.length === 0 ? (
        <div className={`${INNER_CARD} text-center py-8 space-y-2`}>
          <Bot className="w-6 h-6 mx-auto text-white/50" />
          <p className="text-xs text-[#DADADA]">No delivery logs match the selected filters.</p>
        </div>
      ) : (
        <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
          {deliveries.map((d) => {
            const serverName =
              (d.bot_metadata && typeof d.bot_metadata.serverName === 'string' && d.bot_metadata.serverName) ||
              (d.conversation_id ? groupNameMap.get(d.conversation_id) || d.conversation_id.slice(0, 8) : 'Platform');
            const isFailed = d.status === 'failed';
            const isSent = d.status === 'sent';
            return (
              <div
                key={d.id}
                className={`${INNER_CARD} space-y-2 text-xs ${
                  isFailed ? 'border-red-500/60 bg-red-950/15' : ''
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                        isFailed
                          ? 'bg-red-500 text-white'
                          : isSent
                          ? 'bg-emerald-500 text-black'
                          : 'bg-amber-400 text-black'
                      }`}
                    >
                      {isFailed ? (
                        <AlertTriangle className="w-3 h-3" />
                      ) : (
                        <CheckCircle2 className="w-3 h-3" />
                      )}
                      {String(d.status || 'pending')}
                    </span>
                    <span className="font-bold text-white">{getEventLabel(d.event_type)}</span>
                    <span className="text-[#DADADA]">· {serverName}</span>
                    {d.channel_id && (
                      <span className="text-[10px] font-mono text-[#BDBDBD]">
                        #{String(d.channel_id).slice(0, 8)}
                      </span>
                    )}
                    <span className="text-[10px] font-mono text-[#BDBDBD]">
                      Attempts: {Number(d.attempt_count ?? 1)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono text-[#BDBDBD]">
                      {fmtDate(d.last_attempt_at || d.created_at)}
                    </span>
                    {isFailed && d.conversation_id && (
                      <button
                        type="button"
                        disabled={retryingId === d.id}
                        onClick={() => void handleRetry(d.id)}
                        className={`${BTN_PRIMARY} !min-h-[30px] !px-2.5 inline-flex items-center gap-1`}
                      >
                        <RotateCcw className={`w-3 h-3 ${retryingId === d.id ? 'animate-spin' : ''}`} />
                        {retryingId === d.id ? 'Retrying...' : 'Retry'}
                      </button>
                    )}
                  </div>
                </div>
                {d.content && (
                  <p className="text-white/85 whitespace-pre-wrap break-words bg-black/40 rounded-xl px-3 py-2 border border-white/10">
                    {d.content}
                  </p>
                )}
                {isFailed && d.error_reason && (
                  <p className="text-[11px] text-red-300 font-mono">
                    Error: {String(d.error_reason)}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
