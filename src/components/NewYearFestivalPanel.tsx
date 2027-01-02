import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Coins,
  Gift,
  History,
  Loader2,
  Lock,
  Play,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { formatCoins } from '../data/shopCatalog';
import * as api from '../services/flickApi';
import {
  UNITY_ADS_DEFAULTS,
  getUnityAdsNativeStatus,
  isNativeAndroid,
  playUnityRewardedAdOnAndroid,
} from '../lib/capacitorBridge';
import type { NewYearFestivalState, NewYearMissionProgress } from '../types/flick';
import { AnimatedAvatarDecoration } from './AnimatedAvatarDecoration';

interface NewYearFestivalPanelProps {
  festivalState: NewYearFestivalState | null;
  loading?: boolean;
  reducedMotion: boolean;
  avatarUrl?: string | null;
  displayName?: string;
  currentBalance: number;
  onStateUpdated: (nextState: NewYearFestivalState) => void;
  onBalanceUpdated?: (nextBalance: number) => void;
  onOpenShop?: () => void;
}

function formatFestivalCountdown(endIso: string, nowMs: number): string {
  const endMs = Date.parse(endIso);
  if (!Number.isFinite(endMs)) return '00d 00h 00m 00s';
  const diff = Math.max(0, endMs - nowMs);
  const totalSec = Math.floor(diff / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(d).padStart(2, '0')}d ${String(h).padStart(2, '0')}h ${String(m).padStart(
    2,
    '0'
  )}m ${String(s).padStart(2, '0')}s`;
}

function formatMmSs(seconds: number): string {
  const clamped = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const NewYearFestivalPanel: React.FC<NewYearFestivalPanelProps> = ({
  festivalState,
  loading = false,
  reducedMotion,
  avatarUrl = null,
  displayName = 'Player',
  currentBalance,
  onStateUpdated,
  onBalanceUpdated,
  onOpenShop,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  if (loading && !festivalState) {
    return (
      <section
        aria-label="Flick Chat New Year Festival 2027"
        className="rounded-[26px] bg-[#0B0B0F] border border-amber-400/25 p-5 space-y-3"
      >
        <div className="h-6 w-56 rounded-lg fc-skeleton" />
        <div className="h-24 rounded-2xl fc-skeleton" />
      </section>
    );
  }

  if (!festivalState) return null;

  const { config, isExpired, isActive, currentDay, missions, rewardHistory } = festivalState;
  const completedCount = missions.filter(
    (m) => m.status === 'completed' || m.status === 'claimed'
  ).length;
  const claimedCount = missions.filter((m) => m.status === 'claimed').length;
  const remainingCount = Math.max(0, missions.length - completedCount);
  const progressPct = Math.round((completedCount / Math.max(1, missions.length)) * 100);
  const countdownText = formatFestivalCountdown(config.endDate, nowMs);

  const handleStartMission = async (mission: NewYearMissionProgress) => {
    setActionMessage(null);
    setBusyKey(`start:${mission.day}`);
    try {
      const res = await api.startFestivalMission(mission.day);
      onStateUpdated(res.state);
      setActionMessage({
        type: 'success',
        text: `Day ${mission.day} mission started — stay active for 1m 30s to verify completion.`,
      });
    } catch (err) {
      setActionMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to start mission.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleVerifyMission = async (mission: NewYearMissionProgress) => {
    setActionMessage(null);
    setBusyKey(`complete:${mission.day}`);
    try {
      const res = await api.completeFestivalMission(mission.day);
      onStateUpdated(res.state);
      setActionMessage({
        type: 'success',
        text: `Day ${mission.day} mission verified! Tap Claim Reward to collect coins & ${mission.unlockItemName}.`,
      });
    } catch (err) {
      setActionMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Timer is still running.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleClaimMission = async (mission: NewYearMissionProgress) => {
    setActionMessage(null);
    setBusyKey(`claim:${mission.day}`);
    try {
      const res = await api.claimFestivalMission(mission.day);
      onStateUpdated(res.state);
      onBalanceUpdated?.(res.state.balance);
      setActionMessage({
        type: 'success',
        text: `Reward claimed! +${res.rewardCoins} Coins & unlocked "${res.unlockedItemName}" permanently!`,
      });
    } catch (err) {
      setActionMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to claim mission reward.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleWatchMissionAd = async (mission: NewYearMissionProgress) => {
    setActionMessage(null);
    if (!isNativeAndroid()) {
      setActionMessage({
        type: 'error',
        text: `Unity Rewarded Ads (Game ID ${UNITY_ADS_DEFAULTS.androidGameId}) only run inside the native FLICK CHAT Android app. Open FLICK CHAT on Android to watch the ad and unlock ${mission.unlockItemName}.`,
      });
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setActionMessage({
        type: 'error',
        text: 'Connect to the internet to load and watch a Unity rewarded video.',
      });
      return;
    }

    setBusyKey(`ad:${mission.day}`);
    try {
      const nativeStatus = await getUnityAdsNativeStatus();
      if (!nativeStatus.isOnline) {
        setActionMessage({
          type: 'error',
          text: 'Unity Ads requires an active internet connection.',
        });
        return;
      }
      if (nativeStatus.isLoading || nativeStatus.isShowing) {
        setActionMessage({
          type: 'error',
          text: 'Another rewarded advertisement is already active.',
        });
        return;
      }

      const session = await api.startFestivalMissionAdSession(mission.day);
      const showResult = await playUnityRewardedAdOnAndroid({
        gameId: session.gameId,
        placementId: session.placementId,
        testMode: session.testMode,
        sessionId: session.sessionId,
      });

      const verifyRes = await api.completeFestivalMissionAdSession(mission.day, {
        sessionId: session.sessionId,
        sessionToken: session.sessionToken,
        completionState: showResult.completionState || 'SKIPPED',
        placementId: showResult.placementId,
      });

      if (!verifyRes.rewardEligible || !verifyRes.state) {
        setActionMessage({
          type: 'error',
          text:
            verifyRes.message ||
            `Watch the full rewarded ad without skipping to unlock ${mission.unlockItemName}.`,
        });
        return;
      }

      onStateUpdated(verifyRes.state);
      setActionMessage({
        type: 'success',
        text: `Rewarded ad verified! Tap Claim Reward to collect +${mission.rewardCoins} Coins & ${mission.unlockItemName}.`,
      });
    } catch (err) {
      setActionMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load rewarded video right now.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleClaimDailyBonus = async () => {
    setActionMessage(null);
    setBusyKey('daily-bonus');
    try {
      const res = await api.claimFestivalDailyBonus();
      onStateUpdated(res.state);
      onBalanceUpdated?.(res.state.balance);
      setActionMessage({
        type: 'success',
        text: `+${res.bonusCoins} Festival Daily Coins added to your balance!`,
      });
    } catch (err) {
      setActionMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to claim daily festival reward.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section
      aria-label="Flick Chat New Year Festival 2027"
      data-testid="new-year-festival-panel"
      className="rounded-[26px] bg-gradient-to-b from-[#171208] via-[#0F0F13] to-[#0B0B0E] border border-amber-400/35 p-5 sm:p-6 space-y-5 shadow-[0_20px_54px_rgba(0,0,0,0.68)]"
    >
      {/* Event Banner */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-amber-400/20 pb-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-300 text-black font-display text-[10px] font-bold uppercase tracking-[0.14em]">
              <Sparkles className="w-3 h-3" />
              <span>6-Day Festival</span>
            </span>
            <span className="text-[11px] font-mono-tabular text-amber-200">
              {isExpired
                ? 'Event Ended'
                : isActive
                ? `Mission ${Math.min(missions.length, currentDay || 1)} of ${missions.length} · Ends Jan 6`
                : 'Scheduled'}
            </span>
          </div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-white">
            {config.eventName}
          </h2>
          <p className="text-xs text-[#D6D3D1]">
            Unlock 2 exclusive New Year 2027 profile decorations: 1st today with the 1m 30s mission, and 2nd tomorrow (Jan 3) by watching a rewarded video ad.
          </p>
        </div>

        <div className="text-start sm:text-end shrink-0 space-y-1">
          <p className="text-[11px] uppercase tracking-[0.14em] text-amber-200/80 font-semibold">
            {isExpired ? 'Festival Ended' : 'Event Countdown'}
          </p>
          <p className="font-mono-tabular text-sm sm:text-base font-bold text-amber-200">
            {isExpired ? '00d 00h 00m 00s' : countdownText}
          </p>
        </div>
      </div>

      {/* Event Progress + Unified Balance & Festival Coins */}
      <div className="rounded-[20px] bg-black/50 border border-white/10 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-white">
            Event Progress: {completedCount}/{missions.length} Completed · {remainingCount} Remaining
          </span>
          <span className="font-mono-tabular text-amber-200 font-bold">
            Festival Earned: +{formatCoins(festivalState.festivalCoinsEarned)} Coins · Balance:{' '}
            {formatCoins(currentBalance)} Coins
          </span>
        </div>
        <div
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2.5 w-full rounded-full bg-[#1C1C22] overflow-hidden"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-amber-500 via-yellow-300 to-amber-200 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="text-[11px] text-[#A1A1AA]">
            Claimed Rewards: <strong className="text-white">{claimedCount}/{missions.length}</strong> ·{' '}
            Unlocked Decorations:{' '}
            <strong className="text-white">{festivalState.unlockedItemIds.length}</strong>
          </div>
          <div className="flex items-center gap-2">
            {onOpenShop && (
              <button
                type="button"
                onClick={onOpenShop}
                className="text-[11px] font-semibold text-amber-200 hover:underline cursor-pointer"
              >
                Open 2027 Collection →
              </button>
            )}
            <button
              type="button"
              onClick={() => setHistoryOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-white/80 hover:text-white cursor-pointer"
            >
              <History className="w-3.5 h-3.5" />
              <span>Reward History ({rewardHistory.length})</span>
            </button>
          </div>
        </div>
      </div>

      {/* Daily Festival Bonus Bar */}
      <div className="rounded-[20px] bg-[#141418] border border-amber-300/25 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-amber-300 text-black flex items-center justify-center shrink-0">
            <Gift className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="font-display text-sm font-bold text-white">
              Festival Daily Login Gift
            </p>
            <p className="text-xs text-[#A3A3A3] font-mono-tabular">
              +{config.dailyBonusCoins} Coins · Connected to your Flick Chat balance
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={
            isExpired || !festivalState.canClaimDailyBonusToday || busyKey === 'daily-bonus'
          }
          onClick={() => void handleClaimDailyBonus()}
          className={`min-h-[42px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer press-scale shrink-0 ${
            festivalState.canClaimDailyBonusToday && !isExpired
              ? 'bg-amber-300 hover:bg-amber-200 text-black'
              : 'bg-[#1D1D24] border border-white/15 text-white/60 cursor-not-allowed'
          }`}
        >
          {busyKey === 'daily-bonus' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : festivalState.canClaimDailyBonusToday ? (
            <Coins className="w-3.5 h-3.5" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5" />
          )}
          <span>
            {isExpired
              ? 'Festival Ended'
              : festivalState.canClaimDailyBonusToday
              ? `Claim +${config.dailyBonusCoins} Coins`
              : 'Claimed Today'}
          </span>
        </button>
      </div>

      {actionMessage && (
        <div
          role="status"
          className={`rounded-2xl px-4 py-3 text-xs border ${
            actionMessage.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-400/40 text-emerald-200'
              : 'bg-[#1A1215] border-red-400/40 text-red-200'
          }`}
        >
          {actionMessage.text}
        </div>
      )}

      {/* Day 1 / Day 2 / Day 3 Rotating Profile Decoration Missions */}
      <div className="space-y-3">
        {missions.map((mission) => {
          const startedMs = mission.startedAt ? Date.parse(mission.startedAt) : NaN;
          const elapsedSec = Number.isFinite(startedMs)
            ? Math.max(0, (nowMs - startedMs) / 1000)
            : 0;
          const remainingSec = Math.max(0, mission.durationSeconds - elapsedSec);
          const pct =
            mission.status === 'completed' || mission.status === 'claimed'
              ? 100
              : mission.status === 'in_progress'
              ? Math.min(100, Math.round((elapsedSec / Math.max(1, mission.durationSeconds)) * 100))
              : 0;

          return (
            <div
              key={mission.day}
              data-testid={`ny2027-mission-day-${mission.day}`}
              className="rounded-[22px] bg-[#141419] border border-white/15 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3.5 min-w-0 flex-1">
                <div className="w-16 h-16 rounded-2xl bg-[#09090D] border border-white/10 flex items-center justify-center shrink-0">
                  <AnimatedAvatarDecoration
                    avatarUrl={avatarUrl}
                    centerMode="transparent"
                    decorationId={mission.unlockItemId}
                    name={displayName}
                    size={42}
                    fitWithinPx={60}
                    animated={!reducedMotion}
                  />
                </div>

                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-sm sm:text-base font-bold text-white">
                      {mission.title}
                    </h3>
                    <span className="px-2 py-0.5 rounded-md bg-amber-300/15 border border-amber-300/35 text-[10px] font-bold text-amber-200 font-mono-tabular">
                      +{mission.rewardCoins} Coins + {mission.unlockItemName}
                    </span>
                  </div>

                  <p className="text-xs text-[#A3A3A3] leading-relaxed">
                    {mission.description}
                  </p>

                  {/* Progress bar & timed / rewarded ad status */}
                  <div className="pt-1 space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#D4D4D8]">
                      <span>
                        {mission.status === 'claimed'
                          ? 'Claimed & Unlocked'
                          : mission.status === 'completed'
                          ? mission.requiresAd
                            ? 'Ad Verified — Ready to Claim'
                            : 'Verified — Ready to Claim'
                          : mission.status === 'in_progress'
                          ? remainingSec <= 0
                            ? 'Timer complete — tap Verify'
                            : `Timer: ${formatMmSs(remainingSec)} remaining`
                          : mission.status === 'expired'
                          ? 'Expired (previously unlocked items preserved)'
                          : mission.status === 'locked'
                          ? mission.requiresAd
                            ? 'Unlocks Tomorrow (Jan 3) · Watch 1 Rewarded Ad'
                            : `Unlocks on Festival Day ${mission.day}`
                          : mission.requiresAd
                          ? 'Rewarded Video Ad · Watch 1 Ad'
                          : 'Timed Mission: 01:30'}
                      </span>
                      <span>{pct}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-black/60 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: mission.accentColor,
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="shrink-0">
                {mission.status === 'claimed' ? (
                  <div className="min-h-[42px] px-4 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 text-xs font-bold inline-flex items-center justify-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Claimed</span>
                  </div>
                ) : mission.status === 'completed' ? (
                  <button
                    type="button"
                    disabled={busyKey === `claim:${mission.day}`}
                    onClick={() => void handleClaimMission(mission)}
                    className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-amber-300 hover:bg-amber-200 text-black text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer press-scale"
                  >
                    {busyKey === `claim:${mission.day}` ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trophy className="w-4 h-4" />
                    )}
                    <span>Claim Reward</span>
                  </button>
                ) : mission.status === 'in_progress' && !mission.requiresAd ? (
                  remainingSec <= 0 ? (
                    <button
                      type="button"
                      disabled={busyKey === `complete:${mission.day}`}
                      onClick={() => void handleVerifyMission(mission)}
                      className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-white hover:bg-[#E5E5E5] text-black text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer press-scale"
                    >
                      {busyKey === `complete:${mission.day}` ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      <span>Verify Completion</span>
                    </button>
                  ) : (
                    <div className="min-h-[44px] px-4 rounded-xl bg-[#1D1D24] border border-amber-300/35 text-amber-200 text-xs font-mono-tabular font-bold inline-flex items-center justify-center gap-1.5">
                      <Clock className="w-4 h-4 animate-pulse" />
                      <span>{formatMmSs(remainingSec)}</span>
                    </div>
                  )
                ) : mission.status === 'available' ? (
                  mission.requiresAd ? (
                    <button
                      type="button"
                      disabled={busyKey === `ad:${mission.day}`}
                      onClick={() => void handleWatchMissionAd(mission)}
                      className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-amber-300 hover:bg-amber-200 text-black text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer press-scale"
                    >
                      {busyKey === `ad:${mission.day}` ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current" />
                      )}
                      <span>Watch Ad &amp; Unlock</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyKey === `start:${mission.day}`}
                      onClick={() => void handleStartMission(mission)}
                      className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-white hover:bg-[#E5E5E5] text-black text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer press-scale"
                    >
                      {busyKey === `start:${mission.day}` ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current" />
                      )}
                      <span>Start 1m 30s</span>
                    </button>
                  )
                ) : (
                  <div className="min-h-[42px] px-4 rounded-xl bg-black/50 border border-white/10 text-white/55 text-xs font-semibold inline-flex items-center justify-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" />
                    <span>
                      {mission.status === 'expired'
                        ? 'Ended'
                        : mission.requiresAd
                        ? 'Tomorrow (Jan 3)'
                        : `Day ${mission.day}`}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Collapsible Reward History */}
      {historyOpen && (
        <div className="rounded-[20px] bg-black/55 border border-white/10 p-4 space-y-2.5">
          <p className="font-display text-xs font-bold uppercase tracking-wider text-amber-200">
            Festival Reward History
          </p>
          {rewardHistory.length === 0 ? (
            <p className="text-xs text-[#9E9EA8]">
              Complete festival missions or claim the daily festival bonus to build your reward history.
            </p>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {rewardHistory.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 text-xs py-1.5 border-b border-white/10 last:border-b-0"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-white truncate">{item.title}</p>
                    <p className="text-[11px] text-[#9E9EA8]">
                      {new Date(item.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <span className="font-mono-tabular font-bold text-amber-200 shrink-0">
                    +{item.coinsAwarded} Coins
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
