import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  CoinCenterStatePayload,
  CoinLeaderboardPayload,
  DailyTaskRecord,
} from '../types/flick';
import { formatCoins } from '../data/shopCatalog';
import {
  getUnityAdsNativeStatus,
  isNativeAndroid,
  playUnityRewardedAdOnAndroid,
} from '../lib/capacitorBridge';
import * as api from '../services/flickApi';
import { dedupeById } from '../lib/dedupe';
import { CoinLeaderboardView } from './CoinLeaderboardView';

interface CoinCenterViewProps {
  currentBalance: number;
  reducedMotion: boolean;
  initialState?: CoinCenterStatePayload | null;
  onBalanceUpdated: (nextBalance: number) => void;
  onClose: () => void;
  onOpenShop?: () => void;
}

type AdModalState =
  | {
      step: 'playing';
      task: DailyTaskRecord;
      sessionId: string;
      sessionToken: string;
      phase: 'initializing' | 'loading' | 'showing';
      testMode: boolean;
      supportsPause: boolean;
      elapsedSeconds: number;
      confirmLeaveOpen: boolean;
    }
  | {
      step: 'error';
      task: DailyTaskRecord;
      title: string;
      message: string;
      isPlatformNotice: boolean;
    }
  | {
      step: 'claim_ready';
      task: DailyTaskRecord;
      sessionId: string;
      rewardCoins: number;
      confirmPopupOpen: boolean;
      submitting: boolean;
      claimError: string | null;
    }
  | {
      step: 'claimed_success';
      task: DailyTaskRecord;
      awarded: number;
      newBalance: number;
    };

function formatCountdownUntil(isoDate: string | undefined): string {
  if (!isoDate) return '00:00:00';
  const targetMs = Date.parse(isoDate);
  if (Number.isNaN(targetMs)) return '00:00:00';
  const diff = Math.max(0, targetMs - Date.now());
  const totalSec = Math.floor(diff / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

export const CoinCenterView: React.FC<CoinCenterViewProps> = ({
  currentBalance,
  reducedMotion,
  initialState = null,
  onBalanceUpdated,
  onClose,
  onOpenShop,
}) => {
  const [centerState, setCenterState] = useState<CoinCenterStatePayload | null>(initialState);
  const [loading, setLoading] = useState(!initialState);
  const [error, setError] = useState<string | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [countdownLabel, setCountdownLabel] = useState(() =>
    formatCountdownUntil(initialState?.nextResetAt)
  );

  // Leaderboard sub-screen
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [leaderboardData, setLeaderboardData] = useState<CoinLeaderboardPayload | null>(null);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);

  // Rewarded ad & claim flow state (single active request lock)
  const [adModal, setAdModal] = useState<AdModalState | null>(null);
  const [startingTaskId, setStartingTaskId] = useState<string | null>(null);
  const [claimIdempotencyKey, setClaimIdempotencyKey] = useState<string>('');

  const loadCenter = async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await api.fetchCoinCenterState();
      setCenterState(next);
      onBalanceUpdated(next.balance);
    } catch (err) {
      setError(api.extractApiErrorMessage(err, 'Unable to load Coin Center.'));
    } finally {
      setLoading(false);
    }
  };

  const loadLeaderboard = async () => {
    setLeaderboardLoading(true);
    setLeaderboardError(null);
    try {
      const res = await api.fetchCoinLeaderboard(50);
      setLeaderboardData(res);
    } catch (err) {
      setLeaderboardError(api.extractApiErrorMessage(err, 'Unable to load leaderboard.'));
    } finally {
      setLeaderboardLoading(false);
    }
  };

  useEffect(() => {
    if (!initialState) {
      void loadCenter();
    }
  }, []);

  useEffect(() => {
    if (!centerState?.nextResetAt) return;
    setCountdownLabel(formatCountdownUntil(centerState.nextResetAt));
    const timer = window.setInterval(() => {
      setCountdownLabel(formatCountdownUntil(centerState.nextResetAt));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [centerState?.nextResetAt]);

  useEffect(() => {
    if (adModal?.step !== 'playing') return;
    const timer = window.setInterval(() => {
      setAdModal((prev) =>
        prev?.step === 'playing'
          ? { ...prev, elapsedSeconds: prev.elapsedSeconds + 1 }
          : prev
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, [adModal?.step]);

  const displayedBalance = centerState?.balance ?? currentBalance;

  const activeTasks = useMemo(() => {
    const raw = dedupeById((centerState?.tasks ?? []).filter((t) => t.status !== 'expired'));
    const q = searchQuery.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        String(t.reward_coins).includes(q)
    );
  }, [centerState?.tasks, searchQuery]);

  const completedTodayCount = useMemo(
    () => (centerState?.tasks ?? []).filter((t) => t.status === 'claimed').length,
    [centerState?.tasks]
  );

  const openClaimScreenForTask = (task: DailyTaskRecord, sessionId: string) => {
    const freshKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `claim-${task.id}-${crypto.randomUUID()}`
        : `claim-${task.id}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    setClaimIdempotencyKey(freshKey);
    setAdModal({
      step: 'claim_ready',
      task,
      sessionId,
      rewardCoins: task.reward_coins || 250,
      confirmPopupOpen: false,
      submitting: false,
      claimError: null,
    });
  };

  const handlePlayNow = async (task: DailyTaskRecord) => {
    if (startingTaskId || adModal?.step === 'playing') return;

    if (task.status === 'completed' && task.ad_session_id) {
      openClaimScreenForTask(task, task.ad_session_id);
      return;
    }

    if (task.status !== 'pending') return;

    // Never simulate a rewarded ad or fake completion on Web browsers
    if (!isNativeAndroid()) {
      setAdModal({
        step: 'error',
        task,
        title: 'Android App Required',
        message:
          'Unity Rewarded Video Ads (Game ID 800554800 · BP_Rewarded_Android) only run inside the native FLICK CHAT Android app. Web previews do not simulate ads or grant fake rewards.',
        isPlatformNotice: true,
      });
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setAdModal({
        step: 'error',
        task,
        title: 'You Are Offline',
        message: 'Connect to the internet to load and watch a Unity rewarded video.',
        isPlatformNotice: false,
      });
      return;
    }

    setStartingTaskId(task.id);
    try {
      const nativeStatus = await getUnityAdsNativeStatus();
      if (!nativeStatus.isOnline) {
        setAdModal({
          step: 'error',
          task,
          title: 'No Internet Connection',
          message: 'Unity Ads requires an active internet connection.',
          isPlatformNotice: false,
        });
        return;
      }

      if (nativeStatus.isLoading || nativeStatus.isShowing) {
        setAdModal({
          step: 'error',
          task,
          title: 'Ad Already Active',
          message: 'Another rewarded advertisement request is already in progress.',
          isPlatformNotice: false,
        });
        return;
      }

      const session = await api.startRewardedAdSession({
        taskId: task.id,
        platform: 'android',
      });

      setAdModal({
        step: 'playing',
        task,
        sessionId: session.sessionId,
        sessionToken: session.sessionToken,
        phase: 'initializing',
        testMode: session.testMode,
        supportsPause: session.supportsPause,
        elapsedSeconds: 0,
        confirmLeaveOpen: false,
      });

      const showResult = await playUnityRewardedAdOnAndroid({
        gameId: session.gameId,
        placementId: session.placementId,
        testMode: session.testMode,
        sessionId: session.sessionId,
        onPhaseChange: (phase) => {
          setAdModal((prev) =>
            prev?.step === 'playing' && prev.sessionId === session.sessionId
              ? { ...prev, phase }
              : prev
          );
        },
      });

      let verifyRes = await api.completeRewardedAdSession({
        sessionId: session.sessionId,
        sessionToken: session.sessionToken,
        completionState: showResult.completionState,
        placementId: showResult.placementId,
      });

      if (verifyRes.awaitingS2SVerification && showResult.completionState === 'COMPLETED') {
        for (let attempt = 0; attempt < 5; attempt += 1) {
          await new Promise((resolve) => window.setTimeout(resolve, 1500));
          verifyRes = await api.completeRewardedAdSession({
            sessionId: session.sessionId,
            sessionToken: session.sessionToken,
            completionState: showResult.completionState,
            placementId: showResult.placementId,
          });
          if (!verifyRes.awaitingS2SVerification) break;
        }
      }

      if (!verifyRes.rewardEligible) {
        setAdModal({
          step: 'error',
          task,
          title: verifyRes.awaitingS2SVerification ? 'Verifying Reward' : 'Ad Not Completed',
          message:
            verifyRes.message ||
            'The rewarded advertisement did not finish. Complete the full video to unlock 250 Coins.',
          isPlatformNotice: false,
        });
        return;
      }

      if (verifyRes.alreadyCreditedByS2S) {
        const nextCoins =
          typeof verifyRes.coins === 'number'
            ? verifyRes.coins
            : (centerState?.balance ?? currentBalance) + (verifyRes.rewardCoins ?? task.reward_coins ?? 250);
        const claimedTask = verifyRes.task ?? {
          ...task,
          status: 'claimed' as const,
          ad_session_id: session.sessionId,
        };
        onBalanceUpdated(nextCoins);
        setCenterState((prev) =>
          prev
            ? {
                ...prev,
                balance: nextCoins,
                tasks: prev.tasks.map((t) => (t.id === claimedTask.id ? claimedTask : t)),
              }
            : prev
        );
        setAdModal({
          step: 'claimed_success',
          task: claimedTask,
          awarded: verifyRes.rewardCoins ?? task.reward_coins ?? 250,
          newBalance: nextCoins,
        });
        void loadCenter();
        return;
      }

      const updatedTask = verifyRes.task ?? {
        ...task,
        status: 'completed' as const,
        ad_session_id: session.sessionId,
      };
      setCenterState((prev) =>
        prev
          ? {
              ...prev,
              tasks: prev.tasks.map((t) => (t.id === updatedTask.id ? updatedTask : t)),
            }
          : prev
      );
      openClaimScreenForTask(updatedTask, session.sessionId);
    } catch (err) {
      const msg = api.extractApiErrorMessage(
        err,
        'Unable to load rewarded video right now. Please try again shortly.'
      );
      setAdModal({
        step: 'error',
        task,
        title: 'Advertisement Unavailable',
        message: msg,
        isPlatformNotice: false,
      });
    } finally {
      setStartingTaskId(null);
    }
  };

  const handleCancelPlayingAd = async () => {
    if (adModal?.step !== 'playing') return;
    const current = adModal;
    setAdModal(null);
    try {
      await api.completeRewardedAdSession({
        sessionId: current.sessionId,
        sessionToken: current.sessionToken,
        completionState: 'SKIPPED',
        errorMessage: 'Cancelled by user before completion',
      });
    } catch {
      // Non-blocking cleanup; task stays pending with zero coins granted
    }
  };

  const handleConfirmClaim = async () => {
    if (adModal?.step !== 'claim_ready' || adModal.submitting) return;
    const current = adModal;
    setAdModal({ ...current, submitting: true, claimError: null });
    try {
      const res = await api.claimDailyTaskReward({
        taskId: current.task.id,
        sessionId: current.sessionId,
        idempotencyKey: claimIdempotencyKey,
      });
      onBalanceUpdated(res.coins);
      setCenterState((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          balance: res.coins,
          tasks: prev.tasks.map((t) =>
            t.id === current.task.id
              ? { ...t, status: 'claimed', claimed_at: res.claimedAt }
              : t
          ),
        };
      });
      setAdModal({
        step: 'claimed_success',
        task: current.task,
        awarded: res.awarded,
        newBalance: res.coins,
      });
      void loadCenter();
    } catch (err) {
      setAdModal({
        ...current,
        submitting: false,
        confirmPopupOpen: false,
        claimError: api.extractApiErrorMessage(err, 'Could not claim reward.'),
      });
    }
  };

  if (leaderboardOpen) {
    return (
      <CoinLeaderboardView
        data={leaderboardData}
        loading={leaderboardLoading}
        error={leaderboardError}
        onBack={() => setLeaderboardOpen(false)}
        onRetry={() => void loadLeaderboard()}
      />
    );
  }

  return (
    <div className="flex flex-col h-full w-full bg-[#000000] text-white overflow-hidden">
      {/* Header: Back + Coin Center Title + Search Icon + Leaderboard Icon */}
      <header className="px-4 sm:px-6 py-3.5 border-b border-white/20 bg-[#000000]/95 backdrop-blur-md flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Coin Center"
            className="min-h-[44px] min-w-[44px] rounded-[18px] bg-[#0B0B0B] border border-white/25 hover:border-white/60 text-white flex items-center justify-center cursor-pointer press-scale transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4 text-white" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-base sm:text-lg font-bold text-white truncate">
              Coin Center
            </h1>
            <p className="text-xs text-[#A3A3A3] truncate">
              Daily rewarded tasks · {centerState?.karachiDate ?? 'Asia/Karachi'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSearchOpen((v) => {
                if (v) setSearchQuery('');
                return !v;
              });
            }}
            aria-label="Search daily tasks"
            className={`min-h-[44px] min-w-[44px] rounded-[18px] border flex items-center justify-center cursor-pointer press-scale transition-colors ${
              searchOpen
                ? 'bg-white text-black border-white'
                : 'bg-[#0B0B0B] text-white border-white/25 hover:border-white/60'
            }`}
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setLeaderboardOpen(true);
              void loadLeaderboard();
            }}
            aria-label="Open Coin Leaderboard"
            className="min-h-[44px] min-w-[44px] rounded-[18px] bg-[#0B0B0B] border border-white/25 hover:border-white/60 text-white flex items-center justify-center cursor-pointer press-scale transition-colors"
          >
            <Trophy className="w-4 h-4 text-amber-400" />
          </button>
        </div>
      </header>

      {/* Expandable Task Search Bar */}
      <AnimatePresence>
        {searchOpen && (
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={reducedMotion ? undefined : { opacity: 0, height: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.18 }}
            className="px-4 sm:px-6 py-3 border-b border-white/15 bg-[#080808] overflow-hidden shrink-0"
          >
            <div className="max-w-2xl mx-auto flex items-center gap-2.5 rounded-[18px] bg-[#111111] border border-white/30 px-3.5 min-h-[44px]">
              <Search className="w-4 h-4 text-[#BDBDBD] shrink-0" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search daily tasks by title or coin reward..."
                className="w-full bg-transparent text-sm text-white placeholder:text-[#7A7A7A] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear task search"
                  className="p-1 text-white/70 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Scrollable Content */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 pb-28">
        <div className="max-w-2xl mx-auto space-y-6">
          {/* Hero Balance Card with Animated Coin Circle */}
          <section
            aria-label="Real Coin Balance"
            className="rounded-[26px] bg-[#0B0B0B] border border-white/35 p-5 sm:p-6 shadow-[0_20px_50px_rgba(0,0,0,0.85)]"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="flex items-center gap-4">
                {/* Animated Coin Circle (compositor-only transform/opacity) */}
                <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
                  <motion.div
                    aria-hidden="true"
                    animate={
                      reducedMotion
                        ? undefined
                        : { rotate: 360 }
                    }
                    transition={
                      reducedMotion
                        ? undefined
                        : { repeat: Infinity, duration: 12, ease: 'linear' }
                    }
                    className="absolute inset-0 rounded-full border-2 border-dashed border-amber-400/70 will-change-transform"
                  />
                  <motion.div
                    aria-hidden="true"
                    animate={
                      reducedMotion
                        ? undefined
                        : { scale: [1, 1.07, 1], opacity: [0.55, 0.9, 0.55] }
                    }
                    transition={
                      reducedMotion
                        ? undefined
                        : { repeat: Infinity, duration: 2.6, ease: 'easeInOut' }
                    }
                    className="absolute inset-1.5 rounded-full bg-amber-400/15 border border-amber-300/60 will-change-transform"
                  />
                  <div className="relative w-11 h-11 rounded-full bg-[#111111] border border-amber-300 flex items-center justify-center">
                    <Coins className="w-5 h-5 text-amber-400" />
                  </div>
                </div>

                <div>
                  <p className="text-xs uppercase tracking-[0.16em] text-[#BDBDBD] font-semibold">
                    Current Coin Balance
                  </p>
                  <p className="font-display text-3xl sm:text-4xl font-bold text-white font-mono-tabular mt-0.5">
                    {formatCoins(displayedBalance)}
                    <span className="text-base sm:text-lg text-amber-400 font-semibold ml-1.5">
                      Coins
                    </span>
                  </p>
                  <p className="text-xs text-[#A3A3A3] mt-1 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-white/70 shrink-0" />
                    <span>Resets in {countdownLabel} · Asia/Karachi</span>
                  </p>
                </div>
              </div>

              <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                <div className="text-left sm:text-right">
                  <p className="text-xs text-[#BDBDBD] font-mono-tabular">
                    {completedTodayCount}/{centerState?.dailyQuota ?? activeTasks.length} claimed today
                  </p>
                  <p className="text-[11px] text-[#8F8F8F]">
                    {centerState?.isAccountCreationDay
                      ? 'Welcome Day · 20 Tasks Unlocked'
                      : 'Daily Refresh · 10 Tasks'}
                  </p>
                </div>
                {onOpenShop && (
                  <button
                    type="button"
                    onClick={onOpenShop}
                    className="min-h-[40px] px-4 rounded-[18px] bg-[#111111] hover:bg-[#1B1B1B] border border-white/35 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer press-scale transition-colors"
                  >
                    <ShoppingBag className="w-3.5 h-3.5 text-white" />
                    <span>Shop</span>
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Error Banner */}
          {error && (
            <div className="rounded-[20px] bg-[#111111] border border-white/40 p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-white min-w-0">
                <AlertCircle className="w-4 h-4 text-white shrink-0" />
                <span className="truncate">{error}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadCenter()}
                className="min-h-[36px] px-3 rounded-[14px] bg-white text-black text-xs font-bold shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {/* Daily Tasks Section */}
          <section aria-label="Daily Tasks" className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  Today&apos;s Daily Tasks
                </h2>
                <p className="text-xs text-[#9E9EA8]">
                  Earn 250 Coins per verified Unity rewarded advertisement.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadCenter()}
                disabled={loading}
                aria-label="Refresh daily tasks"
                className="min-h-[38px] px-3 rounded-[16px] bg-[#0B0B0B] border border-white/25 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer press-scale disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {loading && !centerState ? (
              <div className="space-y-3" aria-label="Loading daily tasks">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-[88px] rounded-[22px] bg-[#0B0B0B] border border-white/15 fc-skeleton"
                  />
                ))}
              </div>
            ) : activeTasks.length === 0 ? (
              <div className="rounded-[24px] bg-[#0B0B0B] border border-white/25 p-8 text-center space-y-2">
                <Sparkles className="w-7 h-7 text-white/60 mx-auto" />
                <p className="font-display text-base font-bold text-white">
                  {searchQuery ? 'No matching tasks' : 'No active daily tasks yet'}
                </p>
                <p className="text-xs text-[#A3A3A3]">
                  {searchQuery
                    ? `No daily tasks match "${searchQuery}".`
                    : 'Tap Refresh to generate today’s tasks.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {activeTasks.map((task) => {
                  const isCompleted = task.status === 'completed';
                  const isClaimed = task.status === 'claimed';
                  const isBusy = startingTaskId === task.id;
                  return (
                    <div
                      key={task.id}
                      className={`rounded-[22px] p-4 sm:p-5 border flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 transition-colors ${
                        isClaimed
                          ? 'bg-[#080808] border-white/15 opacity-75'
                          : isCompleted
                          ? 'bg-[#0B0B0B] border-sky-400/60'
                          : 'bg-[#0B0B0B] border-white/28 hover:border-white/55'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <h3 className="font-display text-sm sm:text-base font-bold text-white truncate">
                            {task.title}
                          </h3>
                          {isClaimed && (
                            <CheckCircle2
                              aria-label="Claimed"
                              className="w-4 h-4 text-emerald-400 shrink-0"
                            />
                          )}
                        </div>
                        <p className="text-xs text-[#BDBDBD] leading-relaxed">
                          {task.description}
                        </p>
                        <p className="text-xs font-mono-tabular text-amber-400 font-semibold">
                          +{task.reward_coins} Coins · Unity Rewarded ·{' '}
                          {isClaimed
                            ? 'Claimed'
                            : isCompleted
                            ? 'Ready to Claim'
                            : 'Pending'}
                        </p>
                      </div>

                      <div className="shrink-0">
                        {isClaimed ? (
                          <button
                            type="button"
                            disabled
                            className="w-full sm:w-auto min-h-[44px] px-5 rounded-[18px] bg-[#141414] border border-white/20 text-xs font-bold text-white/60 inline-flex items-center justify-center gap-1.5 cursor-not-allowed"
                          >
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                            <span>Claimed</span>
                          </button>
                        ) : isCompleted ? (
                          <button
                            type="button"
                            onClick={() =>
                              openClaimScreenForTask(task, task.ad_session_id || '')
                            }
                            className="w-full sm:w-auto min-h-[44px] px-5 rounded-[18px] bg-sky-500 hover:bg-sky-400 text-[#031321] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer press-scale transition-colors"
                          >
                            <Coins className="w-4 h-4" />
                            <span>Claim Now</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy || startingTaskId !== null}
                            onClick={() => void handlePlayNow(task)}
                            className="w-full sm:w-auto min-h-[44px] px-5 rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer press-scale transition-colors disabled:opacity-50"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span>{isBusy ? 'Loading Ad...' : 'Play Now'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Preserved Claim History (Collapsible) */}
          {(centerState?.claimedHistory?.length ?? 0) > 0 && (
            <section aria-label="Task Completion History" className="rounded-[22px] bg-[#0B0B0B] border border-white/20 overflow-hidden">
              <button
                type="button"
                onClick={() => setHistoryOpen((v) => !v)}
                className="w-full px-5 py-4 flex items-center justify-between text-left cursor-pointer hover:bg-[#111111] transition-colors"
              >
                <div>
                  <p className="font-display text-sm font-bold text-white">
                    Claimed History ({centerState?.claimedHistory.length})
                  </p>
                  <p className="text-xs text-[#9E9EA8]">
                    Verified task rewards credited to your balance
                  </p>
                </div>
                {historyOpen ? (
                  <ChevronUp className="w-4 h-4 text-white" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-white" />
                )}
              </button>

              {historyOpen && (
                <div className="px-5 pb-4 space-y-2 border-t border-white/15 pt-3">
                  {dedupeById(centerState?.claimedHistory ?? []).map((item) => (
                    <div
                      key={item.id}
                      className="rounded-[16px] bg-[#111111] border border-white/15 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-white">
                          Daily Task · {item.task_date}
                        </p>
                        <p className="text-[11px] text-[#9E9EA8] font-mono-tabular truncate">
                          {new Date(item.claimed_at).toLocaleString()}
                        </p>
                      </div>
                      <span className="font-mono-tabular font-bold text-amber-400 shrink-0">
                        +{item.reward_coins} Coins
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </main>

      {/* REWARDED AD / CLAIM SCREEN / OUTCOME MODALS */}
      <AnimatePresence>
        {adModal && (
          <motion.div
            key="coin-ad-modal-backdrop"
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          >
            {/* 1. ACTIVE NATIVE REWARDED AD SESSION OVERLAY */}
            {adModal.step === 'playing' && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Rewarded Advertisement"
                className="w-full max-w-md rounded-[26px] bg-[#0B0B0B] border-2 border-white/70 p-6 space-y-5 shadow-[0_24px_70px_rgba(0,0,0,0.95)] relative"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.16em] text-[#BDBDBD] font-semibold">
                      Unity Rewarded Video {adModal.testMode ? '· Test Mode' : ''}
                    </p>
                    <h2 className="font-display text-lg font-bold text-white mt-0.5">
                      {adModal.task.title}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setAdModal((prev) =>
                        prev?.step === 'playing'
                          ? { ...prev, confirmLeaveOpen: true }
                          : prev
                      )
                    }
                    aria-label="Close advertisement"
                    className="min-h-[40px] min-w-[40px] rounded-full bg-[#151515] border border-white/40 text-white flex items-center justify-center cursor-pointer press-scale"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="rounded-[20px] bg-[#111111] border border-white/20 p-5 text-center space-y-3">
                  <div className="w-12 h-12 rounded-full bg-white/10 border border-white/30 flex items-center justify-center mx-auto">
                    <Play className="w-5 h-5 text-white animate-pulse" />
                  </div>
                  <p className="text-sm font-semibold text-white">
                    {adModal.phase === 'initializing'
                      ? 'Initializing Unity Ads SDK...'
                      : adModal.phase === 'loading'
                      ? 'Loading rewarded video...'
                      : 'Watching rewarded video...'}
                  </p>
                  <p className="text-xs font-mono-tabular text-[#BDBDBD]">
                    Elapsed: {adModal.elapsedSeconds}s · Placement BP_Rewarded_Android
                  </p>
                  <p className="text-[11px] text-[#9E9EA8]">
                    Pausing is not supported by Unity Rewarded Ads. Finish the full ad callback to unlock {adModal.task.reward_coins} Coins.
                  </p>
                </div>

                {adModal.confirmLeaveOpen && (
                  <div className="rounded-[20px] bg-[#151515] border border-white/60 p-4 space-y-3">
                    <p className="font-display text-sm font-bold text-white">
                      Cancel Rewarded Ad?
                    </p>
                    <p className="text-xs text-[#DADADA]">
                      If you leave before completion, no coins will be rewarded for this task.
                    </p>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setAdModal((prev) =>
                            prev?.step === 'playing'
                              ? { ...prev, confirmLeaveOpen: false }
                              : prev
                          )
                        }
                        className="min-h-[42px] rounded-[16px] bg-white text-black text-xs font-bold cursor-pointer press-scale"
                      >
                        Continue Watching
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCancelPlayingAd()}
                        className="min-h-[42px] rounded-[16px] bg-[#0B0B0B] border border-white/40 text-white text-xs font-bold cursor-pointer press-scale"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 2. HONEST PLATFORM / FAILURE / OFFLINE MODAL */}
            {adModal.step === 'error' && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label={adModal.title}
                className="w-full max-w-md rounded-[26px] bg-[#0B0B0B] border-2 border-white/75 p-6 space-y-4 shadow-[0_24px_70px_rgba(0,0,0,0.95)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <AlertCircle className="w-5 h-5 text-white shrink-0" />
                    <h2 className="font-display text-lg font-bold text-white">
                      {adModal.title}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAdModal(null)}
                    aria-label="Close dialog"
                    className="min-h-[36px] min-w-[36px] rounded-full bg-[#151515] border border-white/30 text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-sm text-[#DADADA] leading-relaxed">
                  {adModal.message}
                </p>

                <button
                  type="button"
                  onClick={() => setAdModal(null)}
                  className="w-full min-h-[46px] rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black text-sm font-bold cursor-pointer press-scale"
                >
                  Got It
                </button>
              </div>
            )}

            {/* 3. MODULE 3 CLAIM SCREEN — ANIMATED BLUE COIN CIRCLES + 250 COINS + CLAIM NOW */}
            {adModal.step === 'claim_ready' && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Claim Task Reward"
                className="w-full max-w-md rounded-[26px] bg-[#0B0B0B] border-2 border-white/80 p-6 sm:p-7 text-center space-y-6 shadow-[0_24px_70px_rgba(0,0,0,0.95)] relative"
              >
                <button
                  type="button"
                  onClick={() => !adModal.submitting && setAdModal(null)}
                  aria-label="Close claim dialog"
                  className="absolute top-4 right-4 min-h-[38px] min-w-[38px] rounded-full bg-[#151515] border border-white/30 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>

                {/* Animated Blue Coin Circles */}
                <div className="relative w-32 h-32 mx-auto flex items-center justify-center">
                  <motion.div
                    aria-hidden="true"
                    animate={
                      reducedMotion
                        ? undefined
                        : { scale: [1, 1.14, 1], opacity: [0.35, 0.75, 0.35] }
                    }
                    transition={
                      reducedMotion
                        ? undefined
                        : { repeat: Infinity, duration: 2.2, ease: 'easeInOut' }
                    }
                    className="absolute inset-0 rounded-full bg-blue-500/20 border-2 border-blue-400/70 will-change-transform"
                  />
                  <motion.div
                    aria-hidden="true"
                    animate={reducedMotion ? undefined : { rotate: -360 }}
                    transition={
                      reducedMotion
                        ? undefined
                        : { repeat: Infinity, duration: 10, ease: 'linear' }
                    }
                    className="absolute inset-3 rounded-full border-2 border-dashed border-sky-400 will-change-transform"
                  />
                  <motion.div
                    aria-hidden="true"
                    animate={
                      reducedMotion
                        ? undefined
                        : { scale: [0.96, 1.04, 0.96] }
                    }
                    transition={
                      reducedMotion
                        ? undefined
                        : { repeat: Infinity, duration: 1.8, ease: 'easeInOut' }
                    }
                    className="relative w-20 h-20 rounded-full bg-gradient-to-br from-sky-400 to-blue-600 border-2 border-white flex items-center justify-center shadow-[0_0_32px_rgba(56,189,248,0.65)] will-change-transform"
                  >
                    <Coins className="w-9 h-9 text-white" />
                  </motion.div>
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs uppercase tracking-[0.18em] text-sky-400 font-bold">
                    Task Completed
                  </p>
                  <h2 className="font-display text-3xl font-bold text-white font-mono-tabular">
                    {adModal.rewardCoins} Coins
                  </h2>
                  <p className="text-xs text-[#DADADA]">
                    {adModal.task.title} verified · Ready to claim into your real balance.
                  </p>
                </div>

                {adModal.claimError && (
                  <p className="text-xs text-red-400 font-medium">{adModal.claimError}</p>
                )}

                {!adModal.confirmPopupOpen ? (
                  <button
                    type="button"
                    disabled={adModal.submitting}
                    onClick={() =>
                      setAdModal((prev) =>
                        prev?.step === 'claim_ready'
                          ? { ...prev, confirmPopupOpen: true }
                          : prev
                      )
                    }
                    className="w-full min-h-[48px] rounded-[20px] bg-sky-500 hover:bg-sky-400 text-[#031321] text-sm font-bold cursor-pointer press-scale transition-colors"
                  >
                    Claim Now
                  </button>
                ) : (
                  <div className="rounded-[20px] bg-[#111111] border border-white/50 p-4 space-y-3 text-left">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
                      <p className="font-display text-sm font-bold text-white">
                        Confirm Coin Claim
                      </p>
                    </div>
                    <p className="text-xs text-[#DADADA]">
                      Credit +{adModal.rewardCoins} Coins to your FLICK CHAT balance now?
                    </p>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={adModal.submitting}
                        onClick={() =>
                          setAdModal((prev) =>
                            prev?.step === 'claim_ready'
                              ? { ...prev, confirmPopupOpen: false }
                              : prev
                          )
                        }
                        className="min-h-[42px] rounded-[16px] bg-[#0B0B0B] border border-white/40 text-white text-xs font-bold cursor-pointer press-scale disabled:opacity-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={adModal.submitting}
                        onClick={() => void handleConfirmClaim()}
                        className="min-h-[42px] rounded-[16px] bg-white text-black text-xs font-bold cursor-pointer press-scale disabled:opacity-50"
                      >
                        {adModal.submitting ? 'Claiming...' : 'Confirm Claim'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 4. CLAIMED SUCCESS STATE */}
            {adModal.step === 'claimed_success' && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Coins Credited"
                className="w-full max-w-md rounded-[26px] bg-[#0B0B0B] border-2 border-white/80 p-6 text-center space-y-5 shadow-[0_24px_70px_rgba(0,0,0,0.95)]"
              >
                <div className="w-16 h-16 rounded-full bg-sky-500/20 border-2 border-sky-400 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-8 h-8 text-sky-400" />
                </div>
                <div className="space-y-1">
                  <h2 className="font-display text-2xl font-bold text-white font-mono-tabular">
                    +{adModal.awarded} Coins Claimed
                  </h2>
                  <p className="text-xs text-[#DADADA]">
                    Updated Balance: {formatCoins(adModal.newBalance)} Coins
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAdModal(null)}
                  className="w-full min-h-[46px] rounded-[18px] bg-white text-black text-sm font-bold cursor-pointer press-scale"
                >
                  Done
                </button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
