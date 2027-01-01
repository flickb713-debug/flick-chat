import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CalendarCheck2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  Gift,
  History,
  Loader2,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trophy,
  Video,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  CoinCenterStatePayload,
  CoinLeaderboardPayload,
  DailyTaskRecord,
  NewYearFestivalState,
} from '../types/flick';
import { formatCoins } from '../data/shopCatalog';
import {
  DAILY_LOGIN_REWARD_COINS,
  evaluateDailyLoginStatus,
} from '../lib/dailyLoginReward';
import {
  UNITY_ADS_DEFAULTS,
  getUnityAdsNativeStatus,
  initializeUnityAdsOnAndroid,
  isNativeAndroid,
  playUnityRewardedAdOnAndroid,
} from '../lib/capacitorBridge';
import * as api from '../services/flickApi';
import { dedupeById } from '../lib/dedupe';
import { useI18n } from '../lib/i18n';
import { CoinLeaderboardView } from './CoinLeaderboardView';
import { NewYearFestivalPanel } from './NewYearFestivalPanel';

interface CoinCenterViewProps {
  currentBalance: number;
  lastCoinClaimAt?: string | null;
  coinSyncing?: boolean;
  coinConfirmed?: boolean;
  reducedMotion: boolean;
  initialState?: CoinCenterStatePayload | null;
  festivalState?: NewYearFestivalState | null;
  avatarUrl?: string | null;
  displayName?: string;
  onFestivalStateChange?: (next: NewYearFestivalState) => void;
  onBalanceUpdated: (nextBalance: number) => void;
  onDailyClaimed?: (payload: { coins: number; lastCoinClaimAt: string; nextClaimAt: string }) => void;
  onClose: () => void;
  onOpenShop?: () => void;
}

type SdkPhase = 'web_only' | 'idle' | 'initializing' | 'ready' | 'error';

type AdModalState =
  | {
      step: 'playing';
      task: DailyTaskRecord;
      sessionId: string;
      sessionToken: string;
      phase: 'initializing' | 'loading' | 'showing';
      testMode: boolean;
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
  if (!isoDate) return '00h 00m 00s';
  const targetMs = Date.parse(isoDate);
  if (Number.isNaN(targetMs)) return '00h 00m 00s';
  const diff = Math.max(0, targetMs - Date.now());
  const totalSec = Math.floor(diff / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

function classifyUnityAdError(rawMessage: string): { title: string; message: string } {
  const lower = rawMessage.toLowerCase();
  if (
    lower.includes('initializ') ||
    lower.includes('sdk') ||
    lower.includes('invalid_argument') ||
    lower.includes('internal_error')
  ) {
    return {
      title: 'SDK Initialization Failed',
      message: rawMessage || 'Unity Ads SDK failed to initialize. Please retry in a moment.',
    };
  }
  if (lower.includes('already claimed') || lower.includes('duplicate')) {
    return {
      title: 'Reward Already Claimed',
      message: 'This rewarded ad session has already been credited. No duplicate reward was added.',
    };
  }
  if (
    lower.includes('network') ||
    lower.includes('offline') ||
    lower.includes('timeout') ||
    lower.includes('failed to fetch') ||
    lower.includes('connection')
  ) {
    return {
      title: 'Network Error',
      message: 'Check your internet connection and try watching the rewarded video again.',
    };
  }
  if (lower.includes('no_fill') || lower.includes('no fill') || lower.includes('unavailable')) {
    return {
      title: 'Ad Unavailable',
      message: 'No rewarded video is available right now. Please try again shortly.',
    };
  }
  if (lower.includes('skip') || lower.includes('closed') || lower.includes('not completed')) {
    return {
      title: 'Ad Closed Early',
      message: 'Finish watching the entire rewarded video to unlock 250 Coins.',
    };
  }
  if (lower.includes('validat') || lower.includes('signature') || lower.includes('token') || lower.includes('s2s')) {
    return {
      title: 'Reward Validation Failed',
      message: rawMessage || 'The server could not verify this ad completion. Zero coins were added.',
    };
  }
  if (lower.includes('load')) {
    return {
      title: 'Ad Load Failed',
      message: rawMessage || 'Could not load the rewarded video right now. Please retry.',
    };
  }
  return {
    title: 'Advertisement Unavailable',
    message: rawMessage || 'Unable to load rewarded video right now. Please try again shortly.',
  };
}

export const CoinCenterView: React.FC<CoinCenterViewProps> = ({
  currentBalance,
  lastCoinClaimAt = null,
  coinSyncing = false,
  coinConfirmed = true,
  reducedMotion,
  initialState = null,
  festivalState: propFestivalState = null,
  avatarUrl = null,
  displayName = 'Player',
  onFestivalStateChange,
  onBalanceUpdated,
  onDailyClaimed,
  onClose,
  onOpenShop,
}) => {
  const { t, formatDate } = useI18n();
  const [centerState, setCenterState] = useState<CoinCenterStatePayload | null>(initialState);
  const [localFestivalState, setLocalFestivalState] = useState<NewYearFestivalState | null>(
    propFestivalState
  );
  const [festivalLoading, setFestivalLoading] = useState(false);
  const [loading, setLoading] = useState(!initialState);
  const [error, setError] = useState<string | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerFilter, setLedgerFilter] = useState<string>('all');
  const [ledgerTxs, setLedgerTxs] = useState<Array<{
    id: string;
    txType: string;
    amount: number;
    balanceBefore: number | null;
    balanceAfter: number | null;
    reason: string | null;
    createdAt: string;
  }>>([]);
  const [countdownLabel, setCountdownLabel] = useState(() =>
    formatCountdownUntil(initialState?.nextResetAt)
  );
  const [dailyLastClaimAt, setDailyLastClaimAt] = useState<string | null>(
    initialState?.dailyLogin?.lastClaimAt ?? lastCoinClaimAt ?? null
  );
  const [dailyClaiming, setDailyClaiming] = useState(false);
  const [dailyClaimError, setDailyClaimError] = useState<string | null>(null);
  const [dailyClaimSuccess, setDailyClaimSuccess] = useState<number | null>(null);
  const [dailyTick, setDailyTick] = useState(() => Date.now());
  const dailyClaimInFlightRef = useRef(false);

  // Unity Ads SDK initialization state (proactive on Android WebView)
  const [sdkPhase, setSdkPhase] = useState<SdkPhase>(() =>
    isNativeAndroid() ? 'initializing' : 'web_only'
  );
  const [sdkErrorDetail, setSdkErrorDetail] = useState<string | null>(null);

  // Leaderboard sub-screen
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [leaderboardData, setLeaderboardData] = useState<CoinLeaderboardPayload | null>(null);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);

  // Rewarded ad & claim flow state (single active request lock via refs to block rapid double-taps)
  const [adModal, setAdModal] = useState<AdModalState | null>(null);
  const [startingTaskId, setStartingTaskId] = useState<string | null>(null);
  const [claimIdempotencyKey, setClaimIdempotencyKey] = useState<string>('');
  const playInFlightRef = useRef(false);
  const claimInFlightRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const initUnitySdk = async (forceTestMode?: boolean) => {
    if (!isNativeAndroid()) {
      setSdkPhase('web_only');
      return;
    }
    setSdkPhase('initializing');
    setSdkErrorDetail(null);
    try {
      const status = await getUnityAdsNativeStatus();
      if (!mountedRef.current) return;
      if (status.initialized) {
        setSdkPhase('ready');
        return;
      }
      if (!status.isOnline) {
        setSdkPhase('error');
        setSdkErrorDetail('No internet connection.');
        return;
      }
      await initializeUnityAdsOnAndroid({
        gameId: status.gameId || UNITY_ADS_DEFAULTS.androidGameId,
        testMode: typeof forceTestMode === 'boolean' ? forceTestMode : status.testMode,
      });
      if (!mountedRef.current) return;
      setSdkPhase('ready');
    } catch (err) {
      if (!mountedRef.current) return;
      setSdkPhase('error');
      setSdkErrorDetail(
        err instanceof Error ? err.message : 'Unable to initialize Unity Ads SDK.'
      );
    }
  };

  const loadLedgerTransactions = async (txTypeFilter = ledgerFilter) => {
    setLedgerLoading(true);
    try {
      const res = await api.fetchMyCoinTransactions({
        limit: 40,
        txType: txTypeFilter !== 'all' ? txTypeFilter : undefined,
      });
      if (!mountedRef.current) return;
      const normalized = dedupeById(res.transactions ?? []).map((tx) => {
        const meta = (tx.metadata ?? {}) as Record<string, unknown>;
        return {
          id: tx.id,
          txType: tx.tx_type,
          amount: Number(tx.amount ?? 0),
          balanceBefore: typeof tx.balance_before === 'number' ? tx.balance_before : null,
          balanceAfter: typeof tx.balance_after === 'number' ? tx.balance_after : null,
          reason: typeof meta.reason === 'string' && meta.reason.trim() ? meta.reason : tx.source_type || null,
          createdAt: tx.created_at,
        };
      });
      setLedgerTxs(normalized);
      if (typeof res.balance === 'number') {
        onBalanceUpdated(res.balance);
      }
    } catch {
      // Preserve existing list silently
    } finally {
      if (mountedRef.current) setLedgerLoading(false);
    }
  };

  const loadCenter = async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await api.fetchCoinCenterState();
      if (!mountedRef.current) return;
      setCenterState(next);
      if (next.dailyLogin?.lastClaimAt !== undefined) {
        setDailyLastClaimAt(next.dailyLogin.lastClaimAt);
      }
      onBalanceUpdated(next.balance);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(api.extractApiErrorMessage(err, 'Unable to load Coin Center.'));
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (lastCoinClaimAt && !dailyLastClaimAt) {
      setDailyLastClaimAt(lastCoinClaimAt);
    }
  }, [lastCoinClaimAt, dailyLastClaimAt]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setDailyTick(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (dailyClaimSuccess === null) return;
    const timer = window.setTimeout(() => {
      if (mountedRef.current) setDailyClaimSuccess(null);
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [dailyClaimSuccess]);

  const dailyLoginStatus = useMemo(
    () => evaluateDailyLoginStatus(dailyLastClaimAt, dailyTick),
    [dailyLastClaimAt, dailyTick]
  );

  const dailyCountdownLabel = useMemo(
    () => formatCountdownUntil(dailyLoginStatus.nextClaimAt),
    [dailyLoginStatus.nextClaimAt, dailyTick]
  );

  const handleClaimDailyLogin = async () => {
    if (dailyClaimInFlightRef.current || dailyLoginStatus.claimedToday) return;
    dailyClaimInFlightRef.current = true;
    setDailyClaiming(true);
    setDailyClaimError(null);
    try {
      const res = await api.claimDailyCoins();
      if (!mountedRef.current) return;
      setDailyLastClaimAt(res.lastCoinClaimAt);
      setDailyClaimSuccess(res.awarded);
      setCenterState((prev) =>
        prev
          ? {
              ...prev,
              balance: res.coins,
              dailyLogin: {
                rewardCoins: res.awarded,
                utcDate: res.utcDate ?? evaluateDailyLoginStatus(res.lastCoinClaimAt).utcDate,
                lastClaimAt: res.lastCoinClaimAt,
                claimedToday: true,
                canClaim: false,
                nextClaimAt: res.nextClaimAt,
                remainingMs: Math.max(0, Date.parse(res.nextClaimAt) - Date.now()),
              },
            }
          : prev
      );
      onBalanceUpdated(res.coins);
      onDailyClaimed?.({
        coins: res.coins,
        lastCoinClaimAt: res.lastCoinClaimAt,
        nextClaimAt: res.nextClaimAt,
      });
    } catch (err) {
      if (!mountedRef.current) return;
      setDailyClaimError(
        api.extractApiErrorMessage(err, 'Unable to claim daily login reward.')
      );
    } finally {
      dailyClaimInFlightRef.current = false;
      if (mountedRef.current) setDailyClaiming(false);
    }
  };

  const loadLeaderboard = async () => {
    setLeaderboardLoading(true);
    setLeaderboardError(null);
    try {
      const res = await api.fetchCoinLeaderboard(50);
      if (!mountedRef.current) return;
      setLeaderboardData(res);
    } catch (err) {
      if (!mountedRef.current) return;
      setLeaderboardError(api.extractApiErrorMessage(err, 'Unable to load leaderboard.'));
    } finally {
      if (mountedRef.current) setLeaderboardLoading(false);
    }
  };

  useEffect(() => {
    if (propFestivalState) {
      setLocalFestivalState(propFestivalState);
    }
  }, [propFestivalState]);

  useEffect(() => {
    if (!initialState) {
      void loadCenter();
    }
    if (!propFestivalState && typeof api.fetchFestivalState === 'function') {
      setFestivalLoading(true);
      void api
        .fetchFestivalState()
        .then((nextFest) => {
          if (!mountedRef.current || !nextFest) return;
          setLocalFestivalState(nextFest);
          onFestivalStateChange?.(nextFest);
        })
        .catch(() => {})
        .finally(() => {
          if (mountedRef.current) setFestivalLoading(false);
        });
    }
    if (isNativeAndroid()) {
      void initUnitySdk();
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
    const raw = dedupeById((centerState?.tasks ?? []).filter((tItem) => tItem.status !== 'expired'));
    const q = searchQuery.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter(
      (tItem) =>
        tItem.title.toLowerCase().includes(q) ||
        tItem.description.toLowerCase().includes(q) ||
        String(tItem.reward_coins).includes(q)
    );
  }, [centerState?.tasks, searchQuery]);

  const featuredChallenge = useMemo(() => {
    const all = dedupeById((centerState?.tasks ?? []).filter((tItem) => tItem.status !== 'expired'));
    return (
      all.find((tItem) => tItem.title.toLowerCase().includes('#1')) ||
      all.find((tItem) => tItem.title.toLowerCase().includes('daily video challenge')) ||
      all[0] ||
      null
    );
  }, [centerState?.tasks]);

  const featuredChallenge2 = useMemo(() => {
    const all = dedupeById((centerState?.tasks ?? []).filter((tItem) => tItem.status !== 'expired'));
    return (
      all.find((tItem) => tItem.title.toLowerCase().includes('#2')) ||
      all.find((tItem) => tItem.task_index === 2 && tItem.id !== featuredChallenge?.id) ||
      all.find((tItem) => tItem.id !== featuredChallenge?.id) ||
      null
    );
  }, [centerState?.tasks, featuredChallenge?.id]);

  const completedTodayCount = useMemo(
    () => (centerState?.tasks ?? []).filter((tItem) => tItem.status === 'claimed').length,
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
    if (playInFlightRef.current || startingTaskId || adModal?.step === 'playing') return;

    if (task.status === 'completed' && task.ad_session_id) {
      openClaimScreenForTask(task, task.ad_session_id);
      return;
    }

    if (task.status !== 'pending') return;

    // Never simulate a rewarded ad or grant fake coins on web browsers
    if (!isNativeAndroid()) {
      setAdModal({
        step: 'error',
        task,
        title: 'Android App Required',
        message:
          `Unity Rewarded Video Ads (Game ID ${UNITY_ADS_DEFAULTS.androidGameId} · ${UNITY_ADS_DEFAULTS.rewardedPlacementId}) only run inside the native FLICK CHAT Android app. Web browsers do not simulate ads or grant fake rewards.`,
        isPlatformNotice: true,
      });
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setAdModal({
        step: 'error',
        task,
        title: 'No Internet Connection',
        message: 'Connect to the internet to load and watch a Unity rewarded video.',
        isPlatformNotice: false,
      });
      return;
    }

    playInFlightRef.current = true;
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
        elapsedSeconds: 0,
        confirmLeaveOpen: false,
      });

      const showResult = await playUnityRewardedAdOnAndroid({
        gameId: session.gameId,
        placementId: session.placementId,
        testMode: session.testMode,
        sessionId: session.sessionId,
        onPhaseChange: (phase) => {
          if (phase === 'loading' || phase === 'showing') {
            setSdkPhase('ready');
          }
          setAdModal((prev) =>
            prev?.step === 'playing' && prev.sessionId === session.sessionId
              ? { ...prev, phase }
              : prev
          );
        },
      });

      if (showResult.completionState !== 'COMPLETED' || !showResult.rewardEligible) {
        try {
          await api.completeRewardedAdSession({
            sessionId: session.sessionId,
            sessionToken: session.sessionToken,
            completionState: showResult.completionState || 'SKIPPED',
            placementId: showResult.placementId,
            errorMessage: 'Closed before completion',
          });
        } catch {
          // Non-blocking audit report; zero coins granted
        }
        setAdModal({
          step: 'error',
          task,
          title: 'Ad Closed Early',
          message:
            'The rewarded advertisement was closed before completion. Watch the full video to unlock 250 Coins.',
          isPlatformNotice: false,
        });
        return;
      }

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
          title: verifyRes.awaitingS2SVerification
            ? 'Verifying Reward'
            : 'Reward Validation Failed',
          message:
            verifyRes.message ||
            'The server could not verify this completed advertisement. Zero coins were added.',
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
                tasks: prev.tasks.map((item) => (item.id === claimedTask.id ? claimedTask : item)),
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
              tasks: prev.tasks.map((item) => (item.id === updatedTask.id ? updatedTask : item)),
            }
          : prev
      );
      openClaimScreenForTask(updatedTask, session.sessionId);
    } catch (err) {
      const rawMsg = api.extractApiErrorMessage(
        err,
        'Unable to load rewarded video right now. Please try again shortly.'
      );
      const classified = classifyUnityAdError(rawMsg);
      if (classified.title === 'SDK Initialization Failed') {
        setSdkPhase('error');
        setSdkErrorDetail(rawMsg);
      }
      setAdModal({
        step: 'error',
        task,
        title: classified.title,
        message: classified.message,
        isPlatformNotice: false,
      });
    } finally {
      playInFlightRef.current = false;
      if (mountedRef.current) setStartingTaskId(null);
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
    if (adModal?.step !== 'claim_ready' || adModal.submitting || claimInFlightRef.current) return;
    claimInFlightRef.current = true;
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
          tasks: prev.tasks.map((item) =>
            item.id === current.task.id
              ? { ...item, status: 'claimed', claimed_at: res.claimedAt }
              : item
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
        claimError: api.extractApiErrorMessage(err, 'Could not validate and claim reward.'),
      });
    } finally {
      claimInFlightRef.current = false;
    }
  };

  const sdkStatusLabel =
    sdkPhase === 'ready'
      ? 'SDK Ready'
      : sdkPhase === 'initializing'
      ? 'Initializing SDK…'
      : sdkPhase === 'error'
      ? 'SDK Error'
      : 'Android App Only';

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
    <div className="flex flex-col h-full w-full bg-[#000000] text-white light:bg-[#F5F5F7] light:text-[#0A0A0A] overflow-hidden transition-colors duration-200">
      {/* Header */}
      <header className="px-4 sm:px-6 py-3.5 border-b border-white/20 light:border-black/10 bg-[#000000]/95 light:bg-white/95 backdrop-blur-md flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.back')}
            className="min-h-[44px] min-w-[44px] rounded-[18px] bg-[#0B0B0B] border border-white/25 hover:border-white/60 text-white light:bg-[#F1F1F4] light:border-black/15 light:text-[#0A0A0A] flex items-center justify-center cursor-pointer press-scale transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4 rtl-flip" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-base sm:text-lg font-bold truncate">
              {t('coins.title')}
            </h1>
            <p className="text-xs text-[#A3A3A3] light:text-[#555555] truncate">
              {t('coins.dailyTasks')} · {centerState?.karachiDate ?? 'Asia/Karachi'}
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
            aria-label={t('common.search')}
            className={`min-h-[44px] min-w-[44px] rounded-[18px] border flex items-center justify-center cursor-pointer press-scale transition-colors ${
              searchOpen
                ? 'bg-white text-black border-white light:bg-[#0A0A0A] light:text-white light:border-[#0A0A0A]'
                : 'bg-[#0B0B0B] text-white border-white/25 hover:border-white/60 light:bg-[#F1F1F4] light:text-[#0A0A0A] light:border-black/15'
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
            className="min-h-[44px] min-w-[44px] rounded-[18px] bg-[#0B0B0B] border border-white/25 hover:border-white/60 text-white light:bg-[#F1F1F4] light:border-black/15 light:text-[#0A0A0A] flex items-center justify-center cursor-pointer press-scale transition-colors"
          >
            <Trophy className="w-4 h-4" />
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
            className="px-4 sm:px-6 py-3 border-b border-white/15 light:border-black/10 bg-[#080808] light:bg-white overflow-hidden shrink-0"
          >
            <div className="max-w-2xl mx-auto flex items-center gap-2.5 rounded-[18px] bg-[#111111] light:bg-[#F1F1F4] border border-white/30 light:border-black/15 px-3.5 min-h-[44px]">
              <Search className="w-4 h-4 text-[#BDBDBD] light:text-[#555555] shrink-0" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search daily tasks by title or coin reward..."
                className="w-full bg-transparent text-sm text-white light:text-[#0A0A0A] placeholder:text-[#7A7A7A] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear task search"
                  className="p-1 text-white/70 hover:text-white light:text-black/60 light:hover:text-black cursor-pointer"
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
        <div className="max-w-2xl mx-auto space-y-5">
          {/* Hero Balance Card — Monochrome B&W */}
          <section
            aria-label="Real Coin Balance"
            className="rounded-[26px] bg-[#0B0B0B] light:bg-white border border-white/25 light:border-black/10 p-5 sm:p-6 shadow-[0_20px_50px_rgba(0,0,0,0.65)] light:shadow-[0_12px_32px_rgba(0,0,0,0.06)]"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="flex items-center gap-4">
                <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
                  <motion.div
                    aria-hidden="true"
                    animate={reducedMotion ? undefined : { rotate: 360 }}
                    transition={
                      reducedMotion
                        ? undefined
                        : { repeat: Infinity, duration: 14, ease: 'linear' }
                    }
                    className="absolute inset-0 rounded-full border-2 border-dashed border-white/45 light:border-black/35 will-change-transform"
                  />
                  <div className="relative w-11 h-11 rounded-full bg-white text-black light:bg-[#0A0A0A] light:text-white flex items-center justify-center">
                    <Coins className="w-5 h-5" />
                  </div>
                </div>

                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs uppercase tracking-[0.16em] text-[#A3A3A3] light:text-[#555555] font-semibold">
                      Current Coin Balance
                    </p>
                    {loading || (coinSyncing && !coinConfirmed && !centerState) ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-white/10 border border-white/25 text-[10px] font-semibold text-[#DADADA]">
                        <Loader2 className="w-2.5 h-2.5 animate-spin" />
                        {displayedBalance > 0 ? 'Cached · Syncing…' : 'Loading…'}
                      </span>
                    ) : error && !centerState ? (
                      <button
                        type="button"
                        onClick={() => void loadCenter()}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-white/10 hover:bg-white/20 border border-white/30 text-[10px] font-semibold text-white cursor-pointer"
                      >
                        <RefreshCw className="w-2.5 h-2.5" />
                        Retry balance
                      </button>
                    ) : coinConfirmed || centerState ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-white/10 border border-white/20 text-[10px] font-semibold text-white/80">
                        <CheckCircle2 className="w-2.5 h-2.5" />
                        Confirmed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-white/10 border border-white/20 text-[10px] font-semibold text-[#BDBDBD]">
                        <AlertCircle className="w-2.5 h-2.5" />
                        Cached
                      </span>
                    )}
                  </div>
                  <p className="font-display text-3xl sm:text-4xl font-bold font-mono-tabular mt-0.5">
                    {!coinConfirmed && !centerState && (loading || coinSyncing) && displayedBalance === 0
                      ? '—'
                      : formatCoins(displayedBalance)}
                    <span className="text-base sm:text-lg text-[#BDBDBD] light:text-[#555555] font-semibold ms-1.5">
                      Coins
                    </span>
                  </p>
                  <p className="text-xs text-[#9E9EA8] light:text-[#666666] mt-1 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>Resets in {countdownLabel}</span>
                  </p>
                </div>
              </div>

              <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                <div className="text-start sm:text-end">
                  <p className="text-xs text-[#BDBDBD] light:text-[#444444] font-mono-tabular">
                    {completedTodayCount}/{centerState?.dailyQuota ?? activeTasks.length} claimed today
                  </p>
                  <p className="text-[11px] text-[#8F8F8F] light:text-[#666666]">
                    {centerState?.isAccountCreationDay
                      ? 'Welcome Day · 20 Tasks'
                      : 'Daily Refresh · 10 Tasks'}
                  </p>
                </div>
                {onOpenShop && (
                  <button
                    type="button"
                    onClick={onOpenShop}
                    className="min-h-[40px] px-4 rounded-[18px] bg-[#141414] hover:bg-[#1E1E1E] border border-white/25 text-white light:bg-[#F1F1F4] light:hover:bg-[#E4E4EA] light:border-black/15 light:text-[#0A0A0A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer press-scale transition-colors"
                  >
                    <ShoppingBag className="w-3.5 h-3.5" />
                    <span>{t('profile.shop')}</span>
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Daily Login Reward Card — 50 Coins, Resets at 00:00 UTC */}
          <section
            aria-label="Daily Login Reward"
            data-testid="daily-login-reward-card"
            className="rounded-[26px] bg-[#0B0B0B] light:bg-white border border-white/25 light:border-black/10 p-5 sm:p-6 space-y-4 shadow-[0_18px_46px_rgba(0,0,0,0.55)] light:shadow-[0_12px_32px_rgba(0,0,0,0.06)] relative overflow-hidden"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-[16px] bg-white text-black light:bg-[#0A0A0A] light:text-white flex items-center justify-center shrink-0">
                  <CalendarCheck2 className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-base sm:text-lg font-bold truncate">
                    Daily Login Reward
                  </h2>
                  <p className="text-xs text-[#A3A3A3] light:text-[#555555] font-mono-tabular">
                    +{DAILY_LOGIN_REWARD_COINS} Coins · Resets at 00:00 UTC
                  </p>
                </div>
              </div>
              <span
                className={`text-[11px] font-bold px-3 py-1.5 rounded-[12px] border shrink-0 ${
                  dailyLoginStatus.claimedToday
                    ? 'bg-[#141414] border-white/20 text-white/70 light:bg-[#ECECF0] light:border-black/10 light:text-black/60'
                    : 'bg-white border-white text-black light:bg-[#0A0A0A] light:border-[#0A0A0A] light:text-white'
                }`}
              >
                {dailyLoginStatus.claimedToday ? 'Claimed Today' : 'Available'}
              </span>
            </div>

            <div className="rounded-[18px] bg-[#121212] light:bg-[#F5F5F7] border border-white/15 light:border-black/10 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] uppercase tracking-[0.14em] text-[#9E9EA8] light:text-[#666666] font-semibold">
                  Reward Amount
                </p>
                <p className="font-display text-2xl font-bold font-mono-tabular flex items-center gap-2">
                  <Coins className="w-5 h-5" />
                  <span>{DAILY_LOGIN_REWARD_COINS} Coins</span>
                </p>
              </div>

              <div className="text-start sm:text-end">
                <p className="text-[11px] uppercase tracking-[0.14em] text-[#9E9EA8] light:text-[#666666] font-semibold">
                  Next Reward
                </p>
                <p className="text-xs font-mono-tabular font-semibold text-white/90 light:text-[#1A1A1A] flex items-center gap-1.5 sm:justify-end mt-0.5">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {dailyLoginStatus.claimedToday ? dailyCountdownLabel : 'Ready now'}
                  </span>
                </p>
              </div>
            </div>

            <AnimatePresence>
              {dailyClaimSuccess !== null && (
                <motion.div
                  key="daily-login-success"
                  initial={reducedMotion ? false : { opacity: 0, scale: 0.96, y: 6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={reducedMotion ? undefined : { opacity: 0, scale: 0.96, y: -4 }}
                  transition={{ duration: reducedMotion ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
                  className="rounded-[16px] bg-white text-black light:bg-[#0A0A0A] light:text-white px-4 py-3 flex items-center justify-center gap-2 text-xs font-bold"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>+{dailyClaimSuccess} Coins added to your balance!</span>
                </motion.div>
              )}
            </AnimatePresence>

            {dailyClaimError && (
              <p className="text-xs text-[#E4E4E7] light:text-[#27272A] flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{dailyClaimError}</span>
              </p>
            )}

            {dailyLoginStatus.claimedToday ? (
              <button
                type="button"
                disabled
                className="w-full min-h-[48px] rounded-[18px] bg-[#161616] light:bg-[#ECECF0] border border-white/20 light:border-black/10 text-sm font-bold text-white/60 light:text-black/50 inline-flex items-center justify-center gap-2 cursor-not-allowed"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Claimed Today · Next in {dailyCountdownLabel}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={dailyClaiming}
                onClick={() => void handleClaimDailyLogin()}
                aria-label="Claim 50 Daily Login Coins"
                className="w-full min-h-[48px] rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black light:bg-[#0A0A0A] light:hover:bg-[#222222] light:text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer press-scale transition-colors disabled:opacity-60"
              >
                {dailyClaiming ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Claiming {DAILY_LOGIN_REWARD_COINS} Coins...</span>
                  </>
                ) : (
                  <>
                    <Coins className="w-4 h-4" />
                    <span>Claim {DAILY_LOGIN_REWARD_COINS} Coins</span>
                  </>
                )}
              </button>
            )}
          </section>

          {/* Featured Daily Video Challenge #1 Card — Monochrome B&W */}
          {featuredChallenge && (
            <section
              aria-label="Daily Video Challenge #1"
              data-testid="daily-video-challenge-card"
              className="rounded-[26px] bg-[#0B0B0B] light:bg-white border-2 border-white/40 light:border-[#0A0A0A]/25 p-5 sm:p-6 space-y-4 shadow-[0_18px_46px_rgba(0,0,0,0.6)] light:shadow-[0_12px_32px_rgba(0,0,0,0.06)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-[16px] bg-white text-black light:bg-[#0A0A0A] light:text-white flex items-center justify-center shrink-0">
                    <Video className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-base sm:text-lg font-bold truncate">
                      {featuredChallenge.title}
                    </h2>
                    <p className="text-xs text-[#A3A3A3] light:text-[#555555] font-mono-tabular">
                      Placement: {UNITY_ADS_DEFAULTS.rewardedPlacementId}
                    </p>
                  </div>
                </div>
                <span className="text-[11px] font-bold px-3 py-1.5 rounded-[12px] bg-[#161616] border border-white/25 text-white light:bg-[#F1F1F4] light:border-black/15 light:text-[#0A0A0A] shrink-0">
                  {featuredChallenge.status === 'claimed'
                    ? 'Claimed Today'
                    : featuredChallenge.status === 'completed'
                    ? 'Ready to Claim'
                    : 'Available Today'}
                </span>
              </div>

              <div className="rounded-[18px] bg-[#121212] light:bg-[#F5F5F7] border border-white/15 light:border-black/10 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.14em] text-[#9E9EA8] light:text-[#666666] font-semibold">
                    Verified Reward
                  </p>
                  <p className="font-display text-2xl font-bold font-mono-tabular flex items-center gap-2">
                    <Coins className="w-5 h-5" />
                    <span>{featuredChallenge.reward_coins || 250} Coins</span>
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-[10px] border ${
                      sdkPhase === 'ready'
                        ? 'bg-white text-black border-white light:bg-[#0A0A0A] light:text-white light:border-[#0A0A0A]'
                        : 'bg-black/40 text-[#BDBDBD] border-white/20 light:bg-white light:text-[#444444] light:border-black/15'
                    }`}
                  >
                    {sdkPhase === 'initializing' && <Loader2 className="w-3 h-3 animate-spin" />}
                    {sdkPhase === 'ready' && <CheckCircle2 className="w-3 h-3" />}
                    {sdkPhase === 'error' && <AlertCircle className="w-3 h-3" />}
                    <span>{sdkStatusLabel}</span>
                  </span>
                  {sdkPhase === 'error' && isNativeAndroid() && (
                    <button
                      type="button"
                      onClick={() => void initUnitySdk()}
                      className="min-h-[30px] px-2.5 rounded-[10px] border border-white/30 text-[11px] font-semibold cursor-pointer"
                    >
                      Retry SDK
                    </button>
                  )}
                </div>
              </div>

              {sdkErrorDetail && sdkPhase === 'error' && (
                <p className="text-xs text-[#D4D4D8] light:text-[#333333] flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{sdkErrorDetail}</span>
                </p>
              )}

              <p className="text-xs text-[#A3A3A3] light:text-[#555555] leading-relaxed">
                Watch the complete rewarded video to receive server-verified completion. Coins are awarded only after Unity Ads confirms completion.
              </p>

              {featuredChallenge.status === 'claimed' ? (
                <button
                  type="button"
                  disabled
                  className="w-full min-h-[48px] rounded-[18px] bg-[#161616] light:bg-[#ECECF0] border border-white/20 light:border-black/10 text-sm font-bold text-white/60 light:text-black/50 inline-flex items-center justify-center gap-2 cursor-not-allowed"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Claimed Today</span>
                </button>
              ) : featuredChallenge.status === 'completed' ? (
                <button
                  type="button"
                  onClick={() =>
                    openClaimScreenForTask(featuredChallenge, featuredChallenge.ad_session_id || '')
                  }
                  className="w-full min-h-[48px] rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black light:bg-[#0A0A0A] light:hover:bg-[#222222] light:text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer press-scale transition-colors"
                >
                  <Coins className="w-4 h-4" />
                  <span>Claim Now</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={startingTaskId !== null}
                  onClick={() => void handlePlayNow(featuredChallenge)}
                  aria-label="Watch Video — Daily Video Challenge #1"
                  className="w-full min-h-[48px] rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black light:bg-[#0A0A0A] light:hover:bg-[#222222] light:text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer press-scale transition-colors disabled:opacity-50"
                >
                  {startingTaskId === featuredChallenge.id ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Loading Video…</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-current" />
                      <span>Watch Video · Play Now</span>
                    </>
                  )}
                </button>
              )}
            </section>
          )}

          {/* New Year 2027 3-Day Festival & Daily Profile Decoration Missions */}
          <NewYearFestivalPanel
            festivalState={localFestivalState}
            loading={festivalLoading}
            reducedMotion={reducedMotion}
            avatarUrl={avatarUrl}
            displayName={displayName}
            currentBalance={displayedBalance}
            onStateUpdated={(nextState) => {
              setLocalFestivalState(nextState);
              onFestivalStateChange?.(nextState);
            }}
            onBalanceUpdated={(nextBalance) => {
              setCenterState((prev) => (prev ? { ...prev, balance: nextBalance } : prev));
              onBalanceUpdated(nextBalance);
            }}
            onOpenShop={onOpenShop}
          />

          {/* Featured Daily Video Challenge #2 Card (Gift Icon + Unity Rewarded Video) */}
          {featuredChallenge2 && (
            <section
              aria-label="Daily Video Challenge #2"
              data-testid="daily-video-challenge-2-card"
              className="rounded-[24px] bg-[#0B0B0B] light:bg-white border border-white/30 light:border-[#0A0A0A]/20 p-5 space-y-3 shadow-[0_14px_38px_rgba(0,0,0,0.55)] light:shadow-[0_10px_28px_rgba(0,0,0,0.06)]"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-11 h-11 rounded-[16px] bg-white text-black light:bg-[#0A0A0A] light:text-white flex items-center justify-center shrink-0">
                    <Gift className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <h2 className="font-display text-base font-bold truncate">
                      Daily Video Challenge #2
                    </h2>
                    <p className="text-xs text-[#BDBDBD] light:text-[#555555] leading-relaxed">
                      Watch a verified Unity rewarded video to unlock {featuredChallenge2.reward_coins || 250} Coins.
                    </p>
                    <p className="text-xs font-mono-tabular font-semibold text-white/90 light:text-[#1A1A1A]">
                      +{featuredChallenge2.reward_coins || 250} Coins · Unity Rewarded ·{' '}
                      {featuredChallenge2.status === 'claimed'
                        ? 'Claimed'
                        : featuredChallenge2.status === 'completed'
                        ? 'Ready to Claim'
                        : 'Available'}
                    </p>
                  </div>
                </div>

                <div className="shrink-0">
                  {featuredChallenge2.status === 'claimed' ? (
                    <button
                      type="button"
                      disabled
                      className="w-full sm:w-auto min-h-[44px] px-5 rounded-[18px] bg-[#141414] light:bg-[#E7E7EC] border border-white/20 light:border-black/10 text-xs font-bold text-white/60 light:text-black/50 inline-flex items-center justify-center gap-1.5 cursor-not-allowed"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Claimed</span>
                    </button>
                  ) : featuredChallenge2.status === 'completed' ? (
                    <button
                      type="button"
                      onClick={() =>
                        openClaimScreenForTask(featuredChallenge2, featuredChallenge2.ad_session_id || '')
                      }
                      className="w-full sm:w-auto min-h-[44px] px-5 rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black light:bg-[#0A0A0A] light:hover:bg-[#222222] light:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer press-scale transition-colors"
                    >
                      <Coins className="w-4 h-4" />
                      <span>Claim Now</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={startingTaskId !== null}
                      onClick={() => void handlePlayNow(featuredChallenge2)}
                      aria-label="Play Now — Daily Video Challenge #2"
                      className="w-full sm:w-auto min-h-[44px] px-5 rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black light:bg-[#0A0A0A] light:hover:bg-[#222222] light:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer press-scale transition-colors disabled:opacity-50"
                    >
                      {startingTaskId === featuredChallenge2.id ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Loading Ad…</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>Play Now</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Error Banner */}
          {error && (
            <div className="rounded-[20px] bg-[#111111] light:bg-white border border-white/35 light:border-black/20 p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span className="truncate">{error}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadCenter()}
                className="min-h-[36px] px-3 rounded-[14px] bg-white text-black light:bg-[#0A0A0A] light:text-white text-xs font-bold shrink-0 cursor-pointer"
              >
                {t('common.retry')}
              </button>
            </div>
          )}

          {/* Daily Tasks Section */}
          <section aria-label={t('coins.dailyTasks')} className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <div>
                <h2 className="font-display text-base font-bold">
                  Today&apos;s Daily Tasks
                </h2>
                <p className="text-xs text-[#9E9EA8] light:text-[#555555]">
                  Earn 250 Coins per verified Unity rewarded advertisement.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadCenter()}
                disabled={loading}
                aria-label="Refresh daily tasks"
                className="min-h-[38px] px-3 rounded-[16px] bg-[#0B0B0B] light:bg-white border border-white/25 light:border-black/15 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer press-scale disabled:opacity-50"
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
                    className="h-[88px] rounded-[22px] bg-[#0B0B0B] light:bg-white border border-white/15 light:border-black/10 fc-skeleton"
                  />
                ))}
              </div>
            ) : activeTasks.length === 0 ? (
              <div className="rounded-[24px] bg-[#0B0B0B] light:bg-white border border-white/25 light:border-black/10 p-8 text-center space-y-2">
                <Sparkles className="w-7 h-7 opacity-60 mx-auto" />
                <p className="font-display text-base font-bold">
                  {searchQuery ? 'No matching tasks' : 'No active daily tasks yet'}
                </p>
                <p className="text-xs text-[#A3A3A3] light:text-[#555555]">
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
                          ? 'bg-[#080808] light:bg-[#F1F1F4] border-white/15 light:border-black/10 opacity-75'
                          : isCompleted
                          ? 'bg-[#0B0B0B] light:bg-white border-white/60 light:border-[#0A0A0A]/45'
                          : 'bg-[#0B0B0B] light:bg-white border-white/25 light:border-black/10 hover:border-white/55 light:hover:border-black/30'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <h3 className="font-display text-sm sm:text-base font-bold truncate">
                            {task.title}
                          </h3>
                          {isClaimed && (
                            <CheckCircle2
                              aria-label="Claimed"
                              className="w-4 h-4 shrink-0"
                            />
                          )}
                        </div>
                        <p className="text-xs text-[#BDBDBD] light:text-[#555555] leading-relaxed">
                          {task.description}
                        </p>
                        <p className="text-xs font-mono-tabular font-semibold text-white/90 light:text-[#1A1A1A]">
                          +{task.reward_coins} Coins · Unity Rewarded ·{' '}
                          {isClaimed
                            ? 'Claimed'
                            : isCompleted
                            ? 'Ready to Claim'
                            : 'Available'}
                        </p>
                      </div>

                      <div className="shrink-0">
                        {isClaimed ? (
                          <button
                            type="button"
                            disabled
                            className="w-full sm:w-auto min-h-[44px] px-5 rounded-[18px] bg-[#141414] light:bg-[#E7E7EC] border border-white/20 light:border-black/10 text-xs font-bold text-white/60 light:text-black/50 inline-flex items-center justify-center gap-1.5 cursor-not-allowed"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Claimed</span>
                          </button>
                        ) : isCompleted ? (
                          <button
                            type="button"
                            onClick={() =>
                              openClaimScreenForTask(task, task.ad_session_id || '')
                            }
                            className="w-full sm:w-auto min-h-[44px] px-5 rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black light:bg-[#0A0A0A] light:hover:bg-[#222222] light:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer press-scale transition-colors"
                          >
                            <Coins className="w-4 h-4" />
                            <span>Claim Now</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy || startingTaskId !== null}
                            onClick={() => void handlePlayNow(task)}
                            className="w-full sm:w-auto min-h-[44px] px-5 rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black light:bg-[#0A0A0A] light:hover:bg-[#222222] light:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer press-scale transition-colors disabled:opacity-50"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span>{isBusy ? 'Loading Ad…' : 'Play Now'}</span>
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
            <section
              aria-label="Task Completion History"
              className="rounded-[22px] bg-[#0B0B0B] light:bg-white border border-white/20 light:border-black/10 overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setHistoryOpen((v) => !v)}
                className="w-full px-5 py-4 flex items-center justify-between text-start cursor-pointer hover:bg-[#111111] light:hover:bg-[#F5F5F7] transition-colors"
              >
                <div>
                  <p className="font-display text-sm font-bold">
                    Claimed History ({centerState?.claimedHistory.length})
                  </p>
                  <p className="text-xs text-[#9E9EA8] light:text-[#555555]">
                    Verified task rewards credited to your balance
                  </p>
                </div>
                {historyOpen ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>

              {historyOpen && (
                <div className="px-5 pb-4 space-y-2 border-t border-white/15 light:border-black/10 pt-3">
                  {dedupeById(centerState?.claimedHistory ?? []).map((item) => (
                    <div
                      key={item.id}
                      className="rounded-[16px] bg-[#111111] light:bg-[#F5F5F7] border border-white/15 light:border-black/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold">
                          Daily Task · {item.task_date}
                        </p>
                        <p className="text-[11px] text-[#9E9EA8] light:text-[#666666] font-mono-tabular truncate">
                          {formatDate(item.claimed_at)}
                        </p>
                      </div>
                      <span className="font-mono-tabular font-bold shrink-0">
                        +{item.reward_coins} Coins
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Full Coin Transaction History Ledger */}
          <section
            aria-label="Coin Transaction History"
            className="rounded-[22px] bg-[#0B0B0B] light:bg-white border border-white/20 light:border-black/10 overflow-hidden"
          >
            <button
              type="button"
              onClick={() => {
                const next = !ledgerOpen;
                setLedgerOpen(next);
                if (next && ledgerTxs.length === 0) {
                  void loadLedgerTransactions(ledgerFilter);
                }
              }}
              className="w-full px-5 py-4 flex items-center justify-between text-start cursor-pointer hover:bg-[#111111] light:hover:bg-[#F5F5F7] transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <History className="w-4 h-4 shrink-0 text-white/80 light:text-black/80" />
                <div>
                  <p className="font-display text-sm font-bold">
                    Coin Transaction Ledger
                  </p>
                  <p className="text-xs text-[#9E9EA8] light:text-[#555555]">
                    Full balance credits, purchases, rewards, and owner adjustments with timestamps
                  </p>
                </div>
              </div>
              {ledgerOpen ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
            </button>

            {ledgerOpen && (
              <div className="px-5 pb-5 space-y-3 border-t border-white/15 light:border-black/10 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'daily_claim', label: 'Daily' },
                      { id: 'rewarded_ad', label: 'Ads' },
                      { id: 'shop_purchase', label: 'Shop' },
                      { id: 'admin_grant', label: 'Grants' },
                      { id: 'admin_deduct', label: 'Deducts' },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          setLedgerFilter(tab.id);
                          void loadLedgerTransactions(tab.id);
                        }}
                        className={`px-2.5 py-1 rounded-[6px] text-[11px] font-semibold border cursor-pointer transition ${
                          ledgerFilter === tab.id
                            ? 'bg-white text-black border-white light:bg-[#0A0A0A] light:text-white'
                            : 'bg-[#111111] border-white/20 text-[#BDBDBD] light:bg-[#F1F1F4] light:text-[#444444] light:border-black/10'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={ledgerLoading}
                    onClick={() => void loadLedgerTransactions(ledgerFilter)}
                    className="px-2.5 py-1 rounded-[6px] border border-white/25 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${ledgerLoading ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>

                {ledgerLoading && ledgerTxs.length === 0 ? (
                  <p className="text-xs text-[#9E9EA8] py-3">Loading coin transactions...</p>
                ) : ledgerTxs.length === 0 ? (
                  <p className="text-xs text-[#9E9EA8] py-3">No coin transactions recorded for this filter yet.</p>
                ) : (
                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {ledgerTxs.map((tx) => (
                      <div
                        key={tx.id}
                        className="rounded-[14px] bg-[#111111] light:bg-[#F5F5F7] border border-white/15 light:border-black/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-semibold text-white light:text-black truncate">
                            {tx.reason || tx.txType}
                          </p>
                          <p className="text-[11px] text-[#9E9EA8] light:text-[#666666] font-mono-tabular truncate">
                            {tx.txType} · {formatDate(tx.createdAt)}
                          </p>
                        </div>
                        <div className="text-end shrink-0">
                          <p className={`font-mono-tabular font-bold ${tx.amount >= 0 ? 'text-[#22C55E]' : 'text-[#F87171]'}`}>
                            {tx.amount >= 0 ? `+${formatCoins(tx.amount)}` : formatCoins(tx.amount)} C
                          </p>
                          {typeof tx.balanceAfter === 'number' && (
                            <p className="text-[10px] font-mono-tabular text-[#8F8F8F]">
                              Bal: {formatCoins(tx.balanceAfter)}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </main>

      {/* REWARDED AD / CLAIM SCREEN / OUTCOME MODALS (Strictly NO pause/resume controls) */}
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
                className="w-full max-w-md rounded-[26px] bg-[#0B0B0B] light:bg-white border-2 border-white/70 light:border-black/25 p-6 space-y-5 shadow-[0_24px_70px_rgba(0,0,0,0.95)] relative text-white light:text-[#0A0A0A]"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.16em] text-[#BDBDBD] light:text-[#555555] font-semibold">
                      Unity Rewarded Video {adModal.testMode ? '· Test Mode' : ''}
                    </p>
                    <h2 className="font-display text-lg font-bold mt-0.5">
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
                    className="min-h-[40px] min-w-[40px] rounded-full bg-[#151515] light:bg-[#F1F1F4] border border-white/40 light:border-black/20 flex items-center justify-center cursor-pointer press-scale"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="rounded-[20px] bg-[#111111] light:bg-[#F5F5F7] border border-white/20 light:border-black/10 p-5 text-center space-y-3">
                  <div className="w-12 h-12 rounded-full bg-white/10 light:bg-black/10 border border-white/30 light:border-black/20 flex items-center justify-center mx-auto">
                    {adModal.phase === 'showing' ? (
                      <Video className="w-5 h-5" />
                    ) : (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    )}
                  </div>
                  <p className="text-sm font-semibold">
                    {adModal.phase === 'initializing'
                      ? 'Initializing Unity Ads SDK...'
                      : adModal.phase === 'loading'
                      ? 'Loading rewarded video...'
                      : 'Playing rewarded video...'}
                  </p>
                  <p className="text-xs font-mono-tabular text-[#BDBDBD] light:text-[#555555]">
                    Elapsed: {adModal.elapsedSeconds}s · {UNITY_ADS_DEFAULTS.rewardedPlacementId}
                  </p>
                  <p className="text-[11px] text-[#9E9EA8] light:text-[#666666]">
                    Watch the full video to verify completion and earn {adModal.task.reward_coins} Coins.
                  </p>
                </div>

                {adModal.confirmLeaveOpen && (
                  <div className="rounded-[20px] bg-[#151515] light:bg-[#F1F1F4] border border-white/60 light:border-black/25 p-4 space-y-3">
                    <p className="font-display text-sm font-bold">
                      Cancel Rewarded Ad?
                    </p>
                    <p className="text-xs text-[#DADADA] light:text-[#444444]">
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
                        className="min-h-[42px] rounded-[16px] bg-white text-black light:bg-[#0A0A0A] light:text-white text-xs font-bold cursor-pointer press-scale"
                      >
                        Keep Watching
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCancelPlayingAd()}
                        className="min-h-[42px] rounded-[16px] bg-[#0B0B0B] light:bg-white border border-white/40 light:border-black/20 text-xs font-bold cursor-pointer press-scale"
                      >
                        {t('common.cancel')}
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
                className="w-full max-w-md rounded-[26px] bg-[#0B0B0B] light:bg-white border-2 border-white/75 light:border-black/25 p-6 space-y-4 shadow-[0_24px_70px_rgba(0,0,0,0.95)] text-white light:text-[#0A0A0A]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <AlertCircle className="w-5 h-5 shrink-0" />
                    <h2 className="font-display text-lg font-bold">
                      {adModal.title}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAdModal(null)}
                    aria-label={t('common.close')}
                    className="min-h-[36px] min-w-[36px] rounded-full bg-[#151515] light:bg-[#F1F1F4] border border-white/30 light:border-black/15 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-sm text-[#DADADA] light:text-[#444444] leading-relaxed">
                  {adModal.message}
                </p>

                <button
                  type="button"
                  onClick={() => setAdModal(null)}
                  className="w-full min-h-[46px] rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black light:bg-[#0A0A0A] light:hover:bg-[#222222] light:text-white text-sm font-bold cursor-pointer press-scale"
                >
                  Got It
                </button>
              </div>
            )}

            {/* 3. CLAIM SCREEN — Monochrome B&W */}
            {adModal.step === 'claim_ready' && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Claim Task Reward"
                className="w-full max-w-md rounded-[26px] bg-[#0B0B0B] light:bg-white border-2 border-white/80 light:border-black/25 p-6 sm:p-7 text-center space-y-6 shadow-[0_24px_70px_rgba(0,0,0,0.95)] relative text-white light:text-[#0A0A0A]"
              >
                <button
                  type="button"
                  onClick={() => !adModal.submitting && setAdModal(null)}
                  aria-label={t('common.close')}
                  className="absolute top-4 end-4 min-h-[38px] min-w-[38px] rounded-full bg-[#151515] light:bg-[#F1F1F4] border border-white/30 light:border-black/15 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>

                <div className="relative w-28 h-28 mx-auto flex items-center justify-center">
                  <motion.div
                    aria-hidden="true"
                    animate={
                      reducedMotion
                        ? undefined
                        : { scale: [1, 1.12, 1], opacity: [0.3, 0.7, 0.3] }
                    }
                    transition={
                      reducedMotion
                        ? undefined
                        : { repeat: Infinity, duration: 2.2, ease: 'easeInOut' }
                    }
                    className="absolute inset-0 rounded-full bg-white/10 light:bg-black/10 border-2 border-white/40 light:border-black/30 will-change-transform"
                  />
                  <div className="relative w-20 h-20 rounded-full bg-white text-black light:bg-[#0A0A0A] light:text-white border-2 border-white/80 light:border-black flex items-center justify-center">
                    <Coins className="w-9 h-9" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs uppercase tracking-[0.18em] text-[#BDBDBD] light:text-[#555555] font-bold">
                    Task Completed
                  </p>
                  <h2 className="font-display text-3xl font-bold font-mono-tabular">
                    {adModal.rewardCoins} Coins
                  </h2>
                  <p className="text-xs text-[#DADADA] light:text-[#444444]">
                    {adModal.task.title} verified · Ready to claim into your real balance.
                  </p>
                </div>

                {adModal.claimError && (
                  <p className="text-xs font-medium rounded-[12px] border border-white/30 light:border-black/20 px-3 py-2">
                    {adModal.claimError}
                  </p>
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
                    className="w-full min-h-[48px] rounded-[20px] bg-white hover:bg-[#E5E5E5] text-black light:bg-[#0A0A0A] light:hover:bg-[#222222] light:text-white text-sm font-bold cursor-pointer press-scale transition-colors"
                  >
                    Claim Now
                  </button>
                ) : (
                  <div className="rounded-[20px] bg-[#111111] light:bg-[#F5F5F7] border border-white/50 light:border-black/20 p-4 space-y-3 text-start">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <p className="font-display text-sm font-bold">
                        Confirm Coin Claim
                      </p>
                    </div>
                    <p className="text-xs text-[#DADADA] light:text-[#444444]">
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
                        className="min-h-[42px] rounded-[16px] bg-[#0B0B0B] light:bg-white border border-white/40 light:border-black/20 text-xs font-bold cursor-pointer press-scale disabled:opacity-50"
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        type="button"
                        disabled={adModal.submitting}
                        onClick={() => void handleConfirmClaim()}
                        className="min-h-[42px] rounded-[16px] bg-white text-black light:bg-[#0A0A0A] light:text-white text-xs font-bold cursor-pointer press-scale disabled:opacity-50"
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
                className="w-full max-w-md rounded-[26px] bg-[#0B0B0B] light:bg-white border-2 border-white/80 light:border-black/25 p-6 text-center space-y-5 shadow-[0_24px_70px_rgba(0,0,0,0.95)] text-white light:text-[#0A0A0A]"
              >
                <div className="w-16 h-16 rounded-full bg-white text-black light:bg-[#0A0A0A] light:text-white flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <div className="space-y-1">
                  <h2 className="font-display text-2xl font-bold font-mono-tabular">
                    +{adModal.awarded} Coins Claimed
                  </h2>
                  <p className="text-xs text-[#DADADA] light:text-[#444444]">
                    Updated Balance: {formatCoins(adModal.newBalance)} Coins
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAdModal(null)}
                  className="w-full min-h-[46px] rounded-[18px] bg-white text-black light:bg-[#0A0A0A] light:text-white text-sm font-bold cursor-pointer press-scale"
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
