import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  Loader2,
  Lock,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Trash2,
  Video,
} from 'lucide-react';
import { dedupeById } from '../../lib/dedupe';
import {
  APP_EVENTS,
  STREAMING_QUALITY_OPTIONS,
  VIDEO_CALL_QUALITY_OPTIONS,
  clearLocalCallHistory,
  getLocalCallHistory,
  getStreamingQuality,
  getVideoCallQuality,
  isQualityTierUnlocked,
  setStreamingQuality,
  setVideoCallQuality,
  type CallHistoryEntry,
  type QualityTierId,
} from '../../lib/appPreferences';
import { getEffectiveShardsTier } from '../../lib/shardsConfig';
import {
  clearCallHistoryRemote,
  fetchCallHistoryPage,
} from '../../services/flickApi';
import type { ShardsStatePayload, ShardsTier } from '../../types/flick';
import {
  SETTINGS_TAP_TRANSITION,
  SettingsBanner,
  SettingsCard,
  SettingsPageFrame,
} from './SettingsShell';

function resolveUserTier(shardsState?: ShardsStatePayload | null): ShardsTier {
  if (!shardsState?.subscription) return 'free';
  return getEffectiveShardsTier({
    tier: shardsState.subscription.tier,
    status: shardsState.subscription.status,
    expiresAt: shardsState.subscription.expires_at,
  });
}

export const VideoCallQualityPage: React.FC<{
  shardsState?: ShardsStatePayload | null;
  reducedMotion?: boolean;
  onBack: () => void;
  onOpenShards?: () => void;
}> = ({ shardsState, reducedMotion = false, onBack, onOpenShards }) => {
  const userTier = resolveUserTier(shardsState);
  const [selected, setSelected] = useState<QualityTierId>(() => {
    const saved = getVideoCallQuality();
    const meta = VIDEO_CALL_QUALITY_OPTIONS.find((q) => q.id === saved);
    if (meta && isQualityTierUnlocked(meta.requiredTier, userTier)) return saved;
    return '2k';
  });
  const [notice, setNotice] = useState<string | null>(null);

  const handleSelect = (id: QualityTierId, requiredTier: ShardsTier) => {
    if (!isQualityTierUnlocked(requiredTier, userTier)) {
      setNotice('Upgrade your plan to unlock this quality.');
      onOpenShards?.();
      return;
    }
    setVideoCallQuality(id);
    setSelected(id);
    setNotice(`Video call quality set to ${id.toUpperCase()}.`);
  };

  const currentMeta =
    VIDEO_CALL_QUALITY_OPTIONS.find((q) => q.id === selected) ?? VIDEO_CALL_QUALITY_OPTIONS[0];

  return (
    <SettingsPageFrame
      title="Video Call Quality"
      subtitle={`Current: ${currentMeta.title} · ${userTier === 'shards' ? 'Shards Plan' : userTier === 'basic' ? 'Basic Plan' : 'Free Plan'}`}
      onBack={onBack}
      reducedMotion={reducedMotion}
    >
      {notice && <SettingsBanner message={notice} />}

      <div className="space-y-3">
        {VIDEO_CALL_QUALITY_OPTIONS.map((opt) => {
          const unlocked = isQualityTierUnlocked(opt.requiredTier, userTier);
          const active = selected === opt.id && unlocked;
          return (
            <motion.button
              key={opt.id}
              type="button"
              whileTap={{ scale: 0.975 }}
              transition={SETTINGS_TAP_TRANSITION}
              onClick={() => handleSelect(opt.id, opt.requiredTier)}
              className={`w-full rounded-[24px] p-4 text-left flex items-start justify-between gap-3 transition-colors cursor-pointer ${
                active
                  ? 'border border-white/75 bg-[#141416]'
                  : 'border border-white/20 bg-[#0B0B0B] hover:bg-[#111111] hover:border-white/35'
              }`}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <span>{opt.title}</span>
                  <span className="text-[#DADADA]" aria-hidden="true">—</span>
                  <span className="text-[#DADADA] font-semibold">{opt.planLabel}</span>
                </div>
                <p className="text-xs text-[#DADADA] leading-relaxed">{opt.note}</p>
              </div>
              <div className="shrink-0 pt-0.5">
                {!unlocked ? (
                  <Lock className="w-4 h-4 text-white" />
                ) : active ? (
                  <span className="w-6 h-6 rounded-full bg-white text-black flex items-center justify-center">
                    <Check className="w-3.5 h-3.5" />
                  </span>
                ) : null}
              </div>
            </motion.button>
          );
        })}
      </div>

      <SettingsCard className="text-xs text-[#DADADA] leading-relaxed">
        Actual video resolution depends on your camera hardware, Android/browser WebRTC support, and live network bandwidth. Higher presets are only activated when your account entitlement is verified.
      </SettingsCard>
    </SettingsPageFrame>
  );
};

export const StreamingQualityPage: React.FC<{
  shardsState?: ShardsStatePayload | null;
  reducedMotion?: boolean;
  onBack: () => void;
  onOpenShards?: () => void;
}> = ({ shardsState, reducedMotion = false, onBack, onOpenShards }) => {
  const userTier = resolveUserTier(shardsState);
  const [selected, setSelected] = useState<QualityTierId>(() => {
    const saved = getStreamingQuality();
    const meta = STREAMING_QUALITY_OPTIONS.find((q) => q.id === saved);
    if (meta && isQualityTierUnlocked(meta.requiredTier, userTier)) return saved;
    return '2k';
  });
  const [notice, setNotice] = useState<string | null>(null);

  const handleSelect = (id: QualityTierId, requiredTier: ShardsTier) => {
    if (!isQualityTierUnlocked(requiredTier, userTier)) {
      setNotice('Upgrade your plan to unlock this quality.');
      onOpenShards?.();
      return;
    }
    setStreamingQuality(id);
    setSelected(id);
    setNotice(`Streaming quality set to ${id.toUpperCase()}.`);
  };

  const currentMeta =
    STREAMING_QUALITY_OPTIONS.find((q) => q.id === selected) ?? STREAMING_QUALITY_OPTIONS[0];

  return (
    <SettingsPageFrame
      title="Streaming Quality"
      subtitle={`Current: ${currentMeta.title} · ${userTier === 'shards' ? 'Shards Plan' : userTier === 'basic' ? 'Basic Plan' : 'Free Plan'}`}
      onBack={onBack}
      reducedMotion={reducedMotion}
    >
      {notice && <SettingsBanner message={notice} />}

      <div className="space-y-3">
        {STREAMING_QUALITY_OPTIONS.map((opt) => {
          const unlocked = isQualityTierUnlocked(opt.requiredTier, userTier);
          const active = selected === opt.id && unlocked;
          return (
            <motion.button
              key={opt.id}
              type="button"
              whileTap={{ scale: 0.975 }}
              transition={SETTINGS_TAP_TRANSITION}
              onClick={() => handleSelect(opt.id, opt.requiredTier)}
              className={`w-full rounded-[24px] p-4 text-left flex items-start justify-between gap-3 transition-colors cursor-pointer ${
                active
                  ? 'border border-white/75 bg-[#141416]'
                  : 'border border-white/20 bg-[#0B0B0B] hover:bg-[#111111] hover:border-white/35'
              }`}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <span>{opt.title}</span>
                  <span className="text-[#DADADA]" aria-hidden="true">—</span>
                  <span className="text-[#DADADA] font-semibold">{opt.planLabel}</span>
                </div>
                <p className="text-xs text-[#DADADA] leading-relaxed">{opt.note}</p>
              </div>
              <div className="shrink-0 pt-0.5">
                {!unlocked ? (
                  <Lock className="w-4 h-4 text-white" />
                ) : active ? (
                  <span className="w-6 h-6 rounded-full bg-white text-black flex items-center justify-center">
                    <Check className="w-3.5 h-3.5" />
                  </span>
                ) : null}
              </div>
            </motion.button>
          );
        })}
      </div>

      <SettingsCard className="text-xs text-[#DADADA] leading-relaxed">
        The current WebRTC screen-sharing pipeline caps output to your device display and browser/Android encoder limits. True 6K broadcast output is not supported on devices without compatible hardware encoders.
      </SettingsCard>
    </SettingsPageFrame>
  );
};

function formatDuration(sec: number): string {
  const clean = Math.max(0, Math.round(sec));
  if (clean === 0) return '0s';
  const m = Math.floor(clean / 60);
  const s = clean % 60;
  if (m === 0) return `${s}s`;
  const h = Math.floor(m / 60);
  if (h === 0) return `${m}m ${s}s`;
  return `${h}h ${m % 60}m`;
}

function formatCallTimestamp(raw: string): string {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const CallHistoryPage: React.FC<{
  reducedMotion?: boolean;
  onBack: () => void;
}> = ({ reducedMotion = false, onBack }) => {
  const PAGE_SIZE = 20;
  const [calls, setCalls] = useState<CallHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPage = async (offset: number, append: boolean) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await fetchCallHistoryPage(PAGE_SIZE, offset);
      if (res.migration031Pending) {
        const local = getLocalCallHistory();
        setCalls(local);
        setHasMore(false);
      } else if (append) {
        setCalls((prev) => {
          const seen = new Set(prev.map((c) => c.id));
          return [...prev, ...res.calls.filter((c) => !seen.has(c.id))];
        });
        setHasMore(res.hasMore);
      } else {
        const local = getLocalCallHistory();
        const remoteIds = new Set(res.calls.map((c) => c.id));
        const merged = [...res.calls, ...local.filter((l) => !remoteIds.has(l.id))].sort(
          (a, b) => Date.parse(b.started_at) - Date.parse(a.started_at)
        );
        setCalls(merged);
        setHasMore(res.hasMore);
      }
    } catch {
      setCalls(getLocalCallHistory());
      setHasMore(false);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void loadPage(0, false);
    const onUpdate = () => void loadPage(0, false);
    if (typeof window !== 'undefined') {
      window.addEventListener(APP_EVENTS.callHistoryChange, onUpdate);
      return () => window.removeEventListener(APP_EVENTS.callHistoryChange, onUpdate);
    }
    return undefined;
  }, []);

  const handleClear = async () => {
    setClearing(true);
    setError(null);
    try {
      clearLocalCallHistory();
      await clearCallHistoryRemote().catch(() => {});
      setCalls([]);
      setHasMore(false);
      setConfirmClear(false);
      setNotice('Call history cleared.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear call history.');
    } finally {
      setClearing(false);
    }
  };

  return (
    <SettingsPageFrame
      title="Call History"
      subtitle={calls.length > 0 ? `${calls.length} recorded` : 'Recent voice and video calls'}
      onBack={onBack}
      reducedMotion={reducedMotion}
      rightSlot={
        calls.length > 0 ? (
          <motion.button
            type="button"
            aria-label="Clear call history"
            whileTap={{ scale: 0.93 }}
            transition={SETTINGS_TAP_TRANSITION}
            onClick={() => setConfirmClear(true)}
            className="min-h-[40px] min-w-[40px] rounded-[18px] border border-white/20 bg-[#111111] hover:bg-white/[0.10] hover:border-white/35 flex items-center justify-center text-white transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4 text-white" />
          </motion.button>
        ) : null
      }
    >
      {notice && <SettingsBanner message={notice} />}
      {error && <SettingsBanner tone="error" message={error} />}

      {confirmClear && (
        <SettingsCard className="space-y-3 border-white/35 bg-[#111111]">
          <p className="text-sm font-bold text-white">Clear all call history?</p>
          <p className="text-xs text-[#DADADA]">
            This permanently removes your recorded incoming, outgoing, and missed call entries.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <motion.button
              type="button"
              disabled={clearing}
              whileTap={{ scale: 0.97 }}
              transition={SETTINGS_TAP_TRANSITION}
              onClick={() => setConfirmClear(false)}
              className="min-h-[46px] rounded-[20px] border border-white/20 bg-[#0B0B0B] text-sm font-semibold text-white hover:bg-white/[0.10] transition-colors cursor-pointer"
            >
              Cancel
            </motion.button>
            <motion.button
              type="button"
              disabled={clearing}
              whileTap={{ scale: 0.97 }}
              transition={SETTINGS_TAP_TRANSITION}
              onClick={() => void handleClear()}
              className="min-h-[46px] rounded-[20px] border border-white/80 bg-white text-black text-sm font-semibold hover:bg-white/90 transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              {clearing && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Clear History</span>
            </motion.button>
          </div>
        </SettingsCard>
      )}

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-[72px] rounded-[24px] border border-white/15 bg-[#0B0B0B] animate-pulse" />
          ))}
        </div>
      ) : calls.length === 0 ? (
        <SettingsCard className="py-14 text-center space-y-2">
          <Phone className="w-7 h-7 text-white mx-auto" />
          <p className="text-sm font-bold text-white">No calls yet</p>
          <p className="text-xs text-[#DADADA]">
            Your incoming, outgoing, and missed voice or video calls will appear here.
          </p>
        </SettingsCard>
      ) : (
        <div className="space-y-3">
          {dedupeById(calls).map((c) => {
            const Icon =
              c.status === 'missed'
                ? PhoneMissed
                : c.direction === 'incoming'
                ? PhoneIncoming
                : PhoneOutgoing;
            const label =
              c.status === 'missed'
                ? 'Missed'
                : c.status === 'declined'
                ? 'Declined'
                : c.status === 'cancelled'
                ? 'Cancelled'
                : c.direction === 'incoming'
                ? 'Incoming'
                : 'Outgoing';
            return (
              <div
                key={c.id}
                className="rounded-[24px] border border-white/20 bg-[#0B0B0B] px-4 py-3.5 flex items-center gap-3.5"
              >
                <div className="w-10 h-10 rounded-[18px] border border-white/20 bg-[#111111] flex items-center justify-center text-white shrink-0">
                  <Icon className="w-4 h-4 text-white" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white truncate">{c.peer_name}</p>
                  <p className="text-xs text-[#DADADA] truncate mt-0.5 tabular-nums">
                    {label} · {c.call_type === 'video' ? 'Video' : 'Voice'} ·{' '}
                    {formatCallTimestamp(c.started_at)}
                  </p>
                </div>
                <div className="text-right shrink-0 flex flex-col items-end gap-1">
                  {c.call_type === 'video' ? (
                    <Video className="w-3.5 h-3.5 text-white" />
                  ) : (
                    <Phone className="w-3.5 h-3.5 text-white" />
                  )}
                  <span className="text-[11px] font-semibold text-[#DADADA] tabular-nums">
                    {c.status === 'completed' ? formatDuration(c.duration_seconds) : label}
                  </span>
                </div>
              </div>
            );
          })}

          {hasMore && (
            <motion.button
              type="button"
              disabled={loadingMore}
              whileTap={{ scale: 0.97 }}
              transition={SETTINGS_TAP_TRANSITION}
              onClick={() => void loadPage(calls.length, true)}
              className="w-full min-h-[48px] rounded-[22px] border border-white/20 bg-[#111111] text-sm font-semibold text-white hover:bg-white/[0.10] hover:border-white/35 transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              {loadingMore && <Loader2 className="w-4 h-4 animate-spin text-white" />}
              <span>Load More</span>
            </motion.button>
          )}
        </div>
      )}
    </SettingsPageFrame>
  );
};
