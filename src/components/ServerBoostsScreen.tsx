import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Coins,
  Crown,
  History,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Tag,
  Unlock,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  ADDITIONAL_PERKS_CATALOG,
  ANNUAL_MONTHLY_BOOST_CREDITS,
  BOOST_ACQUIRE_COIN_COST,
  BOOST_LEVEL_CONFIGS,
  computeServerBoostProgress,
  SERVER_TAG_BADGE_PACKS,
  SHARDS_BONUS_BOOSTS,
  type ServerTagBadgePackId,
  type TargetBoostLevelNumber,
} from '../lib/serverBoostConfig';
import * as api from '../services/flickApi';
import type { Conversation, ServerBoostOverviewPayload } from '../types/flick';
import { ServerIcon } from './ServerIcon';
import { ServerTagBadge } from './ServerTagBadge';
import { ButtonLoader, FullPageLoader, InlineRetryError } from './PremiumLoader';

interface ServerBoostsScreenProps {
  group: Conversation;
  onBack: () => void;
  onClose: () => void;
  onOpenServerTagSettings?: () => void;
  onOpenSoundboardSettings?: () => void;
  onOverviewUpdated?: (overview: ServerBoostOverviewPayload) => void;
}

type BoostModalMode = 'allocate' | 'remove' | 'reallocate';

export const ServerBoostsScreen: React.FC<ServerBoostsScreenProps> = ({
  group,
  onBack,
  onClose,
  onOpenServerTagSettings,
  onOpenSoundboardSettings,
  onOverviewUpdated,
}) => {
  const [overview, setOverview] = useState<ServerBoostOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [warningMsg, setWarningMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Allocation / Management Modal
  const [boostModalOpen, setBoostModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<BoostModalMode>('allocate');
  const [selectedQty, setSelectedQty] = useState(1);
  const [confirmStep, setConfirmStep] = useState(false);
  const [sourceGroupId, setSourceGroupId] = useState('');
  const [submittingBoost, setSubmittingBoost] = useState(false);

  // Acquire boosts via FLICK Coins
  const [acquireQty, setAcquireQty] = useState(1);
  const [acquiringCoins, setAcquiringCoins] = useState(false);
  const [showAcquirePanel, setShowAcquirePanel] = useState(false);

  // Level activation state & celebratory popup
  const [activatingLevel, setActivatingLevel] = useState<TargetBoostLevelNumber | null>(null);
  const [activatedPopupLevel, setActivatedPopupLevel] = useState<TargetBoostLevelNumber | null>(null);

  // Buy Now Level Purchase Modal state
  const [buyingLevelModal, setBuyingLevelModal] = useState<
    (typeof import('../lib/serverBoostConfig').BOOST_LEVEL_CONFIGS)[number] | null
  >(null);
  const [buyPaymentMethod, setBuyPaymentMethod] = useState<'coins' | 'money'>('coins');
  const [buyModalError, setBuyModalError] = useState<string | null>(null);
  const [submittingBuyLevel, setSubmittingBuyLevel] = useState(false);

  // Badge pack update
  const [savingBadgePack, setSavingBadgePack] = useState<string | null>(null);

  // Boost A Server (any joined server) 2-step flow
  const [pickServerOpen, setPickServerOpen] = useState(false);
  const [eligibleServers, setEligibleServers] = useState<
    Array<{
      id: string;
      name: string;
      icon_url: string | null;
      boost_count: number;
      boost_level: number;
      activated_boost_level: number;
      my_active_boosts: number;
    }>
  >([]);
  const [loadingEligibleServers, setLoadingEligibleServers] = useState(false);
  const [eligibleServersError, setEligibleServersError] = useState<string | null>(null);
  const [pickedServerId, setPickedServerId] = useState<string | null>(null);
  const [quickPaymentSource, setQuickPaymentSource] = useState<'credit' | 'coins'>('credit');
  const [quickQty, setQuickQty] = useState(1);
  const [submittingQuickBoost, setSubmittingQuickBoost] = useState(false);
  const [quickBoostError, setQuickBoostError] = useState<string | null>(null);

  const onOverviewUpdatedRef = useRef(onOverviewUpdated);
  useEffect(() => {
    onOverviewUpdatedRef.current = onOverviewUpdated;
  }, [onOverviewUpdated]);

  const activeGroupIdRef = useRef(group.id);
  activeGroupIdRef.current = group.id;

  const loadOverview = useCallback(async (force = false) => {
    const requestedGroupId = group.id;
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await api.fetchServerBoostOverview(requestedGroupId, { force });
      if (activeGroupIdRef.current !== requestedGroupId) return;
      setOverview(data);
      onOverviewUpdatedRef.current?.(data);
    } catch (err) {
      if (activeGroupIdRef.current !== requestedGroupId) return;
      setErrorMsg(api.extractApiErrorMessage(err));
    } finally {
      if (activeGroupIdRef.current === requestedGroupId) {
        setLoading(false);
      }
    }
  }, [group.id]);

  useEffect(() => {
    setOverview((prev) => (prev?.groupId === group.id ? prev : null));
    void loadOverview(true);
  }, [group.id, loadOverview]);

  // Keep open screen synced if realtime updates this server's boost count or activated level externally
  useEffect(() => {
    if (submittingBoost || submittingQuickBoost || activatingLevel !== null) return;
    if (!overview || overview.groupId !== group.id) return;
    const propCount = typeof group.boost_count === 'number' ? group.boost_count : null;
    const propActivated =
      typeof group.activated_boost_level === 'number' ? group.activated_boost_level : null;
    if (
      (propCount !== null && propCount !== overview.boostCount) ||
      (propActivated !== null && propActivated !== overview.activatedLevel)
    ) {
      void loadOverview(true);
    }
  }, [
    group.id,
    group.boost_count,
    group.activated_boost_level,
    overview,
    submittingBoost,
    submittingQuickBoost,
    activatingLevel,
    loadOverview,
  ]);

  // Strictly scope overview to the currently selected server so counts can never bleed across servers
  const activeOverview = overview?.groupId === group.id ? overview : null;
  const fallbackBoostCount = Math.max(0, Number(group.boost_count ?? 0));
  const rawBoostCount = activeOverview?.boostCount ?? fallbackBoostCount;
  const rawActivatedLevel = activeOverview?.activatedLevel ?? group.activated_boost_level ?? 0;

  // Single source of truth: prefer exact backend-computed progress payload
  const progressInfo = useMemo(
    () =>
      activeOverview?.progress && activeOverview.progress.activeBoosts === rawBoostCount
        ? activeOverview.progress
        : computeServerBoostProgress(rawBoostCount, rawActivatedLevel),
    [activeOverview?.progress, rawBoostCount, rawActivatedLevel]
  );

  const boostCount = progressInfo.activeBoosts;
  const activatedLevel = progressInfo.activatedLevel;
  const stats = activeOverview?.stats ?? {
    available: 0,
    spent: 0,
    total: 0,
    coinBalance: 0,
    boostCoinPrice: BOOST_ACQUIRE_COIN_COST,
    shardsBonusBoosts: 0,
    annualMonthlyBoosts: 0,
    shardsPlanActive: false,
    shardsTier: 'free' as const,
    annualSubscriptionActive: false,
    currentBillingMonth: null,
    nextMonthlyRenewalAt: null,
  };
  const unitCoinPrice = stats.boostCoinPrice || BOOST_ACQUIRE_COIN_COST;
  const myActiveOnServer = activeOverview?.myActiveBoostsOnServer ?? 0;
  const recentTransactions = activeOverview?.transactions ?? [];
  const pickedServer = useMemo(
    () => eligibleServers.find((s) => s.id === pickedServerId) || null,
    [eligibleServers, pickedServerId]
  );

  const openBoostAServerModal = async () => {
    setPickServerOpen(true);
    setPickedServerId(null);
    setQuickQty(1);
    setQuickBoostError(null);
    setQuickPaymentSource(stats.available > 0 ? 'credit' : 'coins');
    setLoadingEligibleServers(true);
    setEligibleServersError(null);
    try {
      const list = await api.fetchBoostEligibleServers();
      setEligibleServers(list);
    } catch (err) {
      setEligibleServersError(api.extractApiErrorMessage(err));
    } finally {
      setLoadingEligibleServers(false);
    }
  };

  const handleConfirmQuickBoost = async () => {
    if (!pickedServer || submittingQuickBoost) return;
    setSubmittingQuickBoost(true);
    setQuickBoostError(null);
    try {
      const res = await api.quickBoostServer(pickedServer.id, {
        quantity: quickQty,
        paymentSource: quickPaymentSource,
        idempotencyKey: `qb-${pickedServer.id}-${Date.now()}`,
      });
      // Always notify parent so whichever server was boosted updates immediately in App state
      onOverviewUpdatedRef.current?.(res);
      if (pickedServer.id === group.id) {
        setOverview(res);
      } else {
        const refreshed = await api.fetchServerBoostOverview(group.id, { force: true });
        if (activeGroupIdRef.current === group.id) {
          setOverview(refreshed);
          onOverviewUpdatedRef.current?.(refreshed);
        }
      }
      setPickServerOpen(false);
      setPickedServerId(null);
      const costText =
        quickPaymentSource === 'credit'
          ? '0 coins (free boost credit)'
          : `${(quickQty * unitCoinPrice).toLocaleString()} coins`;
      setNoticeMsg(
        `Boosted ${pickedServer.name} with +${quickQty} boost${quickQty === 1 ? '' : 's'} using ${costText}.`
      );
    } catch (err) {
      setQuickBoostError(api.extractApiErrorMessage(err));
    } finally {
      setSubmittingQuickBoost(false);
    }
  };

  const formatTxLabel = (txType: string): string => {
    switch (txType) {
      case 'purchase_coins':
        return 'Coin Purchase';
      case 'shards_grant':
        return 'Shards Plan Bonus';
      case 'annual_monthly_grant':
        return 'Annual Monthly Grant';
      case 'allocate':
        return 'Server Boost';
      case 'remove':
        return 'Boost Reclaimed';
      case 'reallocate_in':
        return 'Moved In';
      case 'reallocate_out':
        return 'Moved Out';
      case 'expired':
        return 'Expired';
      default:
        return txType.replace(/_/g, ' ');
    }
  };

  const formatRenewalDate = (iso: string | null | undefined): string => {
    if (!iso) return 'Not active';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Pending';
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const otherServerAllocations = useMemo(
    () =>
      (activeOverview?.userAllocationsAcrossServers ?? []).filter(
        (alloc) => alloc.conversation_id !== group.id && alloc.quantity > 0
      ),
    [activeOverview?.userAllocationsAcrossServers, group.id]
  );

  const spentPct = stats.total > 0 ? Math.round((stats.spent / stats.total) * 100) : 0;
  const availPct = stats.total > 0 ? Math.max(0, 100 - spentPct) : 0;

  const currentTagPack =
    (activeOverview?.serverTagPreserved.server_tag_badge_pack as ServerTagBadgePackId | null) ||
    (group.server_tag_badge_pack as ServerTagBadgePackId | null) ||
    'classic';

  const openAllocationModal = (mode: BoostModalMode = 'allocate') => {
    setModalMode(mode);
    setConfirmStep(false);
    setWarningMsg(null);
    if (mode === 'reallocate' && otherServerAllocations.length > 0) {
      setSourceGroupId(otherServerAllocations[0].conversation_id);
      setSelectedQty(1);
    } else if (mode === 'remove') {
      setSelectedQty(Math.min(1, Math.max(0, myActiveOnServer)));
    } else {
      setSelectedQty(stats.available > 0 ? 1 : 0);
    }
    setBoostModalOpen(true);
  };

  const handleConfirmBoostOperation = async () => {
    if (selectedQty < 1 || submittingBoost) return;
    setSubmittingBoost(true);
    setWarningMsg(null);
    setErrorMsg(null);
    try {
      let next: ServerBoostOverviewPayload;
      if (modalMode === 'allocate') {
        next = await api.allocateServerBoosts(group.id, selectedQty);
        setNoticeMsg(
          `Allocated ${selectedQty} boost${selectedQty === 1 ? '' : 's'} to ${group.name || 'this server'}.`
        );
      } else if (modalMode === 'remove') {
        next = await api.removeServerBoosts(group.id, selectedQty);
        setNoticeMsg(
          `Reclaimed ${selectedQty} boost${selectedQty === 1 ? '' : 's'} back to your Available balance.`
        );
      } else {
        if (!sourceGroupId) {
          setWarningMsg('Select a source server to move boosts from.');
          setSubmittingBoost(false);
          return;
        }
        next = await api.reallocateServerBoosts(group.id, sourceGroupId, selectedQty);
        setNoticeMsg(
          `Moved ${selectedQty} boost${selectedQty === 1 ? '' : 's'} to ${group.name || 'this server'}.`
        );
      }
      setOverview(next);
      onOverviewUpdated?.(next);
      setBoostModalOpen(false);
      setConfirmStep(false);
    } catch (err) {
      setWarningMsg(api.extractApiErrorMessage(err));
      setConfirmStep(false);
    } finally {
      setSubmittingBoost(false);
    }
  };

  const handleAcquireWithCoins = async () => {
    if (acquiringCoins || acquireQty < 1) return;
    setAcquiringCoins(true);
    setWarningMsg(null);
    try {
      await api.acquireBoostsWithCoins(acquireQty);
      const refreshed = await api.fetchServerBoostOverview(group.id, { force: true });
      setOverview(refreshed);
      onOverviewUpdatedRef.current?.(refreshed);
      setShowAcquirePanel(false);
      setSelectedQty(Math.max(1, refreshed.stats.available > 0 ? 1 : 0));
      setNoticeMsg(
        `Added ${acquireQty} Server Boost${acquireQty === 1 ? '' : 's'} to your Available balance.`
      );
    } catch (err) {
      setWarningMsg(api.extractApiErrorMessage(err));
    } finally {
      setAcquiringCoins(false);
    }
  };

  const handleActivateLevel = async (level: TargetBoostLevelNumber) => {
    setWarningMsg(null);
    setErrorMsg(null);

    if (level > 1 && activatedLevel < level - 1) {
      setWarningMsg(`You must activate Level ${level - 1} first.`);
      return;
    }

    const req = level === 1 ? 2 : level === 2 ? 5 : 7;
    if (boostCount < req) {
      setWarningMsg(`Level ${level} requires ${req} active boosts (server has ${boostCount}).`);
      return;
    }

    if (!activeOverview?.canActivateLevel) {
      setWarningMsg('Only the server owner or authorized admins can activate boost levels.');
      return;
    }

    setActivatingLevel(level);
    try {
      const updated = await api.activateServerBoostLevel(group.id, level);
      setOverview(updated);
      onOverviewUpdated?.(updated);
      setActivatedPopupLevel(level);
    } catch (err) {
      setWarningMsg(api.extractApiErrorMessage(err));
    } finally {
      setActivatingLevel(null);
    }
  };

  const handleSelectBadgePack = async (packId: ServerTagBadgePackId, requiredLevel: number) => {
    if (activatedLevel < requiredLevel) {
      setWarningMsg(`Activate Boost Level ${requiredLevel} to unlock this Server Tag Badge Pack.`);
      return;
    }
    setSavingBadgePack(packId);
    setWarningMsg(null);
    try {
      await api.patchGroupSettings(group.id, { server_tag_badge_pack: packId });
      const refreshed = await api.fetchServerBoostOverview(group.id, { force: true });
      setOverview(refreshed);
      onOverviewUpdatedRef.current?.(refreshed);
      setNoticeMsg('Server Tag Badge Pack applied without changing custom icon or colors.');
    } catch (err) {
      setWarningMsg(api.extractApiErrorMessage(err));
    } finally {
      setSavingBadgePack(null);
    }
  };

  const maxModalQty =
    modalMode === 'allocate'
      ? stats.available
      : modalMode === 'remove'
      ? myActiveOnServer
      : otherServerAllocations.find((a) => a.conversation_id === sourceGroupId)?.quantity ?? 0;

  return (
    <div
      data-testid="server-boosts-screen"
      className="fixed inset-0 z-50 bg-[#050507] text-white flex flex-col overflow-hidden"
    >
      {/* Top Header */}
      <header className="shrink-0 h-16 px-4 sm:px-6 border-b border-white/10 bg-[#0A0A0D]/95 backdrop-blur-md flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="min-w-[44px] h-11 px-3 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center gap-2 text-xs font-semibold transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="hidden sm:inline">Back</span>
        </button>

        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-full bg-white text-black flex items-center justify-center">
            <Zap className="w-4 h-4" />
          </div>
          <h1 className="font-display text-base sm:text-lg font-bold tracking-tight text-white">
            Server Boosts
          </h1>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </header>

      {/* Scrollable Body */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 pb-32 max-w-4xl w-full mx-auto space-y-5">
        {warningMsg && (
          <div
            role="alert"
            className="rounded-[18px] bg-[#1C1917] border border-white/25 px-4 py-3 flex items-start gap-3 text-xs text-white"
          >
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-neutral-200" />
            <span className="flex-1 leading-relaxed">{warningMsg}</span>
            <button
              type="button"
              onClick={() => setWarningMsg(null)}
              className="text-neutral-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {loading && !activeOverview && !errorMsg && (
          <div data-testid="server-boosts-loading">
            <FullPageLoader label="Loading server boost status & perks…" />
          </div>
        )}

        {errorMsg && (
          <div data-testid="server-boosts-error">
            <InlineRetryError message={errorMsg} onRetry={() => void loadOverview(true)} />
          </div>
        )}

        {noticeMsg && (
          <div className="rounded-[18px] bg-white/10 border border-white/20 px-4 py-3 flex items-center justify-between gap-3 text-xs text-white">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
              <span>{noticeMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setNoticeMsg(null)}
              className="text-neutral-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Server Hero & Progress Card */}
        <section className="rounded-[24px] bg-[#101014] border border-white/15 p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-14 h-14 rounded-2xl overflow-hidden bg-black border border-white/15 flex items-center justify-center shrink-0">
                <ServerIcon
                  serverId={group.id}
                  serverName={group.name || 'Server'}
                  customIconUrl={activeOverview?.groupIconUrl ?? group.icon_url}
                  presetIconKey={group.icon_emoji}
                  className="w-full h-full flex items-center justify-center"
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="font-display text-lg font-bold text-white truncate">
                    {activeOverview?.groupName || group.name || 'Community Server'}
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full bg-white text-black text-[11px] font-bold">
                    Level {activatedLevel} Active
                  </span>
                </div>
                <p className="text-xs text-neutral-400 mt-1">
                  {boostCount} active server boost{boostCount === 1 ? '' : 's'} •{' '}
                  {myActiveOnServer} contributed by you
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void loadOverview(true)}
                aria-label="Refresh boost stats"
                className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setShowAcquirePanel((v) => !v)}
                className="h-10 px-4 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Coins className="w-3.5 h-3.5" />
                {unitCoinPrice.toLocaleString()} Coins
              </button>
              <button
                type="button"
                data-testid="boost-a-server-btn"
                onClick={() => void openBoostAServerModal()}
                className="h-10 px-4 rounded-full bg-white text-black hover:bg-neutral-200 text-xs font-extrabold tracking-wide flex items-center gap-1.5 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                BOOST A SERVER
              </button>
            </div>
          </div>

          {/* Progress bar toward next level (strictly synchronized with backend progress) */}
          <div
            data-testid="boost-progress-card"
            className="rounded-[18px] bg-black/70 border border-white/10 p-4 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-white">
                {progressInfo.nextLevel
                  ? `Progress to Level ${progressInfo.nextLevel}`
                  : 'Maximum Boost Level Reached (Level 3)'}
              </span>
              <span
                data-testid="boost-progress-count"
                className="font-mono text-neutral-300 tabular-nums"
              >
                {progressInfo.activeBoosts} / {progressInfo.requiredForNext} Boosts (
                {progressInfo.progressPercent}%)
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressInfo.progressPercent}
              aria-label="Server Boost Progress"
              className="h-3 rounded-full bg-[#191920] border border-white/10 overflow-hidden"
            >
              <motion.div
                data-testid="boost-progress-fill"
                initial={false}
                animate={{ width: `${progressInfo.progressPercent}%` }}
                transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                className="h-full rounded-full bg-gradient-to-r from-neutral-300 via-white to-emerald-200"
                style={{ width: `${progressInfo.progressPercent}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-400">
              <span>Level 1: 2 Boosts • Level 2: 5 Boosts • Level 3: 7 Boosts</span>
              <span data-testid="boost-progress-remaining" className="tabular-nums">
                {progressInfo.nextLevel
                  ? `Remaining: ${progressInfo.boostsNeeded} Boost${progressInfo.boostsNeeded === 1 ? '' : 's'} for Level ${progressInfo.nextLevel}`
                  : 'All tiers unlocked'}
              </span>
            </div>
          </div>

          {/* Acquire Boosts Drawer */}
          {showAcquirePanel && (
            <div className="rounded-[18px] bg-[#16161C] border border-white/20 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-white">Acquire Server Boosts with FLICK Coins</div>
                  <div className="text-[11px] text-neutral-400 mt-0.5">
                    {unitCoinPrice.toLocaleString()} FLICK Coins per boost • Balance: {(stats.coinBalance ?? 0).toLocaleString()} Coins
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAcquireQty((q) => Math.max(1, q - 1))}
                    className="w-8 h-8 rounded-full bg-black border border-white/20 flex items-center justify-center cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-7 text-center text-sm font-bold tabular-nums">{acquireQty}</span>
                  <button
                    type="button"
                    onClick={() => setAcquireQty((q) => Math.min(10, q + 1))}
                    className="w-8 h-8 rounded-full bg-black border border-white/20 flex items-center justify-center cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <button
                type="button"
                disabled={acquiringCoins || (stats.coinBalance ?? 0) < acquireQty * unitCoinPrice}
                onClick={() => void handleAcquireWithCoins()}
                className="w-full h-11 rounded-[14px] bg-white text-black text-xs font-bold hover:bg-neutral-200 disabled:opacity-50 cursor-pointer inline-flex items-center justify-center gap-2"
              >
                {acquiringCoins ? (
                  <ButtonLoader className="text-black" label="Processing" />
                ) : (
                  `Get ${acquireQty} Boost${acquireQty === 1 ? '' : 's'} for ${(acquireQty * unitCoinPrice).toLocaleString()} Coins`
                )}
              </button>
            </div>
          )}

          {/* Synchronized Boost Statistics: Total, Active (Server), Available, Spent */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div
              data-testid="boost-stat-active"
              className="rounded-[18px] bg-[#16161C] border border-white/15 p-4 text-center"
            >
              <div className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">
                Active Boosts
              </div>
              <div className="font-display text-2xl sm:text-3xl font-bold text-white tabular-nums mt-1">
                {loading && !activeOverview ? (
                  <span className="inline-block w-10 h-7 rounded-md bg-white/10 animate-pulse align-middle" />
                ) : (
                  boostCount
                )}
              </div>
              <div className="text-[10px] text-neutral-500 mt-1">On this server</div>
            </div>

            <div
              data-testid="boost-stat-available"
              className="rounded-[18px] bg-[#16161C] border border-white/15 p-4 text-center"
            >
              <div className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">
                Available
              </div>
              <div className="font-display text-2xl sm:text-3xl font-bold text-white tabular-nums mt-1">
                {loading && !activeOverview ? (
                  <span className="inline-block w-10 h-7 rounded-md bg-white/10 animate-pulse align-middle" />
                ) : (
                  stats.available
                )}
              </div>
              <div className="text-[10px] text-neutral-500 mt-1">Ready to allocate</div>
            </div>

            <div
              data-testid="boost-stat-spent"
              className="rounded-[18px] bg-[#16161C] border border-white/15 p-4 text-center"
            >
              <div className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">
                Spent
              </div>
              <div className="font-display text-2xl sm:text-3xl font-bold text-white tabular-nums mt-1">
                {loading && !activeOverview ? (
                  <span className="inline-block w-10 h-7 rounded-md bg-white/10 animate-pulse align-middle" />
                ) : (
                  stats.spent
                )}
              </div>
              <div className="text-[10px] text-neutral-500 mt-1">Active across servers</div>
            </div>

            <div
              data-testid="boost-stat-total"
              className="rounded-[18px] bg-[#16161C] border border-white/15 p-4 text-center"
            >
              <div className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">
                Total Boosts
              </div>
              <div className="font-display text-2xl sm:text-3xl font-bold text-white tabular-nums mt-1">
                {loading && !activeOverview ? (
                  <span className="inline-block w-10 h-7 rounded-md bg-white/10 animate-pulse align-middle" />
                ) : (
                  stats.total
                )}
              </div>
              <div className="text-[10px] text-neutral-500 mt-1">Available + Spent</div>
            </div>
          </div>

          {/* Visual Explanation of Boost Distribution & Usage */}
          <div className="rounded-[18px] bg-[#141419] border border-white/10 p-4 space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-white">
              <span>How Your Boosts Are Distributed</span>
              <span className="text-[11px] text-neutral-400 tabular-nums">
                {stats.spent} Spent / {stats.available} Available
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-black border border-white/10 overflow-hidden flex">
              <div
                className="h-full bg-white transition-all duration-300"
                style={{ width: `${spentPct}%` }}
                title={`Spent (${stats.spent})`}
              />
              <div
                className="h-full bg-emerald-300/60 transition-all duration-300"
                style={{ width: `${availPct}%` }}
                title={`Available (${stats.available})`}
              />
            </div>
            <p className="text-xs text-neutral-400 leading-relaxed">
              Spent boosts remain assigned to servers and do not count toward Available boosts.
              You can allocate Available boosts, reclaim boosts from a server, or move boosts from
              another server anytime.
            </p>
            {(activeOverview?.userAllocationsAcrossServers?.length ?? 0) > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {activeOverview!.userAllocationsAcrossServers.map((alloc) => (
                  <span
                    key={alloc.conversation_id}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black border border-white/15 text-[11px] text-neutral-200"
                  >
                    <Zap className="w-3 h-3 text-white" />
                    <span className="truncate max-w-[140px]">{alloc.server_name}</span>
                    <strong className="text-white tabular-nums">×{alloc.quantity}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Plan Benefits: Standard Price, Shards Plan (2 Free), Annual Subscription (2/Month) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-[18px] bg-black/70 border border-white/12 p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-white">
                <span className="inline-flex items-center gap-1.5">
                  <Coins className="w-3.5 h-3.5" />
                  Coin Balance
                </span>
                <span className="text-[10px] font-semibold text-neutral-400">Standard Rate</span>
              </div>
              <div className="font-display text-xl font-bold text-white tabular-nums">
                {(stats.coinBalance ?? 0).toLocaleString()}
              </div>
              <p className="text-[11px] text-neutral-400">
                1 Server Boost = <strong className="text-white">{unitCoinPrice.toLocaleString()} Coins</strong>
              </p>
            </div>

            <div className="rounded-[18px] bg-black/70 border border-white/12 p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-white">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  Shards Plan
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    stats.shardsPlanActive
                      ? 'bg-white text-black'
                      : 'bg-white/10 text-neutral-400'
                  }`}
                >
                  {stats.shardsPlanActive ? 'Active' : 'Inactive'}
                </span>
              </div>
              <div className="font-display text-xl font-bold text-white tabular-nums">
                {SHARDS_BONUS_BOOSTS.shards} Free Boosts
              </div>
              <p className="text-[11px] text-neutral-400">
                Included with active Shards Plan. Split or combine across any joined server.
              </p>
            </div>

            <div className="rounded-[18px] bg-black/70 border border-white/12 p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-white">
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5" />
                  Annual Plan
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    stats.annualSubscriptionActive
                      ? 'bg-white text-black'
                      : 'bg-white/10 text-neutral-400'
                  }`}
                >
                  {stats.annualSubscriptionActive ? 'Active' : 'Inactive'}
                </span>
              </div>
              <div className="font-display text-xl font-bold text-white tabular-nums">
                {ANNUAL_MONTHLY_BOOST_CREDITS} / Month
              </div>
              <p className="text-[11px] text-neutral-400">
                {stats.annualSubscriptionActive
                  ? `Next monthly credit: ${formatRenewalDate(stats.nextMonthlyRenewalAt)}`
                  : 'Grants 2 credits monthly while active (not 24 upfront).'}
              </p>
            </div>
          </div>
        </section>

        {/* PHASE 2 & 3 — Boost Level System (2 / 5 / 7) */}
        <section className="space-y-3">
          <div className="px-1 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-white">Boost Levels</h2>
              <p className="text-xs text-neutral-400">
                Activate levels sequentially as active boosts reach each threshold.
              </p>
            </div>
            <span className="text-xs font-mono text-neutral-400">
              {boostCount} Active Boosts
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {BOOST_LEVEL_CONFIGS.map((lvl) => {
              const isActivated = activatedLevel >= lvl.level;
              const prerequisiteMet = lvl.level === 1 || activatedLevel >= lvl.level - 1;
              const hasEnoughBoosts = boostCount >= lvl.requiredBoosts;
              const canEnableNow = !isActivated && prerequisiteMet && hasEnoughBoosts;
              const cardProgress = Math.min(100, Math.round((boostCount / lvl.requiredBoosts) * 100));

              return (
                <div
                  key={lvl.level}
                  data-testid={`boost-level-card-${lvl.level}`}
                  className={`rounded-[22px] p-5 flex flex-col justify-between gap-4 border transition-colors ${
                    isActivated
                      ? 'bg-[#17171E] border-white/45'
                      : canEnableNow
                      ? 'bg-[#14141A] border-white/30'
                      : 'bg-[#101014] border-white/12'
                  }`}
                >
                  <div className="space-y-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`w-10 h-10 rounded-2xl flex items-center justify-center border ${
                            isActivated
                              ? 'bg-white text-black border-white'
                              : 'bg-black text-white border-white/20'
                          }`}
                        >
                          {lvl.level === 3 ? (
                            <Crown className="w-5 h-5" />
                          ) : lvl.level === 2 ? (
                            <Sparkles className="w-5 h-5" />
                          ) : (
                            <Zap className="w-5 h-5" />
                          )}
                        </div>
                        <div>
                          <div className="font-display text-base font-bold text-white">
                            {lvl.name}
                          </div>
                          <div className="text-[11px] text-neutral-400 font-semibold">
                            Required: {lvl.requiredBoosts} Boosts
                          </div>
                        </div>
                      </div>

                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold flex items-center gap-1 ${
                          isActivated
                            ? 'bg-white text-black'
                            : hasEnoughBoosts && prerequisiteMet
                            ? 'bg-white/15 text-white border border-white/25'
                            : 'bg-black text-neutral-400 border border-white/10'
                        }`}
                      >
                        {isActivated ? (
                          <>
                            <Unlock className="w-3 h-3" />
                            Unlocked
                          </>
                        ) : (
                          <>
                            <Lock className="w-3 h-3" />
                            Locked
                          </>
                        )}
                      </span>
                    </div>

                    {/* Per-level mini progress */}
                    <div className="space-y-1">
                      <div className="h-1.5 rounded-full bg-black border border-white/10 overflow-hidden">
                        <motion.div
                          initial={false}
                          animate={{ width: `${cardProgress}%` }}
                          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                          className="h-full rounded-full bg-white"
                          style={{ width: `${cardProgress}%` }}
                        />
                      </div>
                      <div className="text-[10px] text-neutral-400 tabular-nums">
                        {Math.min(boostCount, lvl.requiredBoosts)} / {lvl.requiredBoosts} Boosts ({cardProgress}%)
                      </div>
                    </div>

                    {/* Perks list */}
                    <ul className="space-y-1.5">
                      {lvl.perks.map((perk) => (
                        <li
                          key={perk.id}
                          className={`flex items-start gap-2 text-xs ${
                            isActivated ? 'text-white' : 'text-neutral-300'
                          }`}
                        >
                          <Check
                            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                              isActivated ? 'text-emerald-300' : 'text-neutral-500'
                            }`}
                          />
                          <span>{perk.label}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    data-testid={`buy-now-level-${lvl.level}`}
                    disabled={isActivated}
                    onClick={() => {
                      if (isActivated) return;
                      setBuyingLevelModal(lvl);
                      setBuyPaymentMethod('coins');
                      setBuyModalError(null);
                    }}
                    className={`w-full min-h-[44px] rounded-[15px] text-xs font-extrabold tracking-wide transition-colors cursor-pointer flex items-center justify-center gap-2 ${
                      isActivated
                        ? 'bg-white/10 text-neutral-300 border border-white/15 cursor-default'
                        : 'bg-white text-black hover:bg-neutral-200'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" />
                    {isActivated ? `Level ${lvl.level} Unlocked` : 'BUY NOW'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Buy Now Level Purchase Modal */}
        {buyingLevelModal && (
          <div
            data-testid="buy-level-modal"
            className="fixed inset-0 z-[75] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
          >
            <div className="w-full max-w-lg rounded-[28px] bg-[#121217] border border-white/20 p-6 space-y-5 text-white shadow-2xl">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                    Server Boost Purchase
                  </div>
                  <h3 className="font-display text-lg font-bold text-white">
                    Unlock {buyingLevelModal.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (submittingBuyLevel) return;
                    setBuyingLevelModal(null);
                    setBuyModalError(null);
                  }}
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Level Benefits summary */}
              <div className="rounded-[18px] bg-black/70 border border-white/12 p-4 space-y-2">
                <div className="text-xs font-bold text-white">Level Benefits</div>
                <div className="text-xs text-neutral-300 leading-relaxed">
                  {buyingLevelModal.tagline}
                </div>
                <ul className="space-y-1 pt-1">
                  {buyingLevelModal.perks.map((p) => (
                    <li key={p.id} className="text-xs text-neutral-200 flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                      <span>{p.label}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Payment Method Selector */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-neutral-300">Payment Method</label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setBuyPaymentMethod('coins')}
                    className={`rounded-[16px] p-3.5 text-left border transition cursor-pointer ${
                      buyPaymentMethod === 'coins'
                        ? 'bg-white text-black border-white'
                        : 'bg-black text-white border-white/15'
                    }`}
                  >
                    <div className="text-xs font-bold flex items-center gap-1.5">
                      <Coins className="w-3.5 h-3.5" />
                      FLICK Coins
                    </div>
                    <div
                      className={`text-[11px] mt-0.5 tabular-nums ${
                        buyPaymentMethod === 'coins' ? 'text-neutral-700' : 'text-neutral-400'
                      }`}
                    >
                      Instant activation
                    </div>
                  </button>
                  <button
                    type="button"
                    disabled
                    className="rounded-[16px] p-3.5 text-left border border-white/10 bg-black/40 text-neutral-500 cursor-not-allowed opacity-60"
                  >
                    <div className="text-xs font-bold">Real Money</div>
                    <div className="text-[11px] mt-0.5">Coming in Next Update</div>
                  </button>
                </div>
              </div>

              {/* Coin Calculation Summary */}
              {(() => {
                const levelPriceCoins =
                  buyingLevelModal.level === 1
                    ? 20000
                    : buyingLevelModal.level === 2
                    ? 50000
                    : 70000;
                const currentBal = stats.coinBalance ?? 0;
                const remainingBal = currentBal - levelPriceCoins;
                const hasEnough = currentBal >= levelPriceCoins;

                return (
                  <div className="rounded-[18px] bg-black border border-white/15 p-4 space-y-2.5 text-xs">
                    <div className="flex justify-between items-center">
                      <span className="text-neutral-400">Current Coin Balance</span>
                      <span className="font-mono font-bold text-white tabular-nums">
                        {currentBal.toLocaleString()} Coins
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-neutral-400">Purchase Price ({buyingLevelModal.name})</span>
                      <span className="font-mono font-bold text-amber-300 tabular-nums">
                        -{levelPriceCoins.toLocaleString()} Coins
                      </span>
                    </div>
                    <div className="pt-2 border-t border-white/10 flex justify-between items-center">
                      <span className="font-semibold text-white">Remaining Balance</span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          hasEnough ? 'text-emerald-300' : 'text-red-400'
                        }`}
                      >
                        {remainingBal.toLocaleString()} Coins
                      </span>
                    </div>
                    {!hasEnough && (
                      <div className="pt-1 text-[11px] text-red-400 font-medium">
                        Insufficient FLICK Coins. You need {(levelPriceCoins - currentBal).toLocaleString()} more coins.
                      </div>
                    )}
                  </div>
                );
              })()}

              {buyModalError && (
                <div role="alert" className="rounded-xl bg-red-950/60 border border-red-500/30 px-3.5 py-2.5 text-xs text-red-200">
                  {buyModalError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  disabled={submittingBuyLevel}
                  onClick={() => setBuyingLevelModal(null)}
                  className="min-h-[46px] rounded-[16px] bg-[#1A1A20] border border-white/20 hover:border-white/40 text-xs font-bold text-white cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={submittingBuyLevel}
                  onClick={async () => {
                    if (!buyingLevelModal || submittingBuyLevel) return;
                    setSubmittingBuyLevel(true);
                    setBuyModalError(null);
                    try {
                      const levelNum = buyingLevelModal.level;
                      const res = await api.activateServerBoostLevel(group.id, levelNum);
                      setOverview(res);
                      onOverviewUpdatedRef.current?.(res);
                      setBuyingLevelModal(null);
                      setActivatedPopupLevel(levelNum);
                    } catch (err) {
                      setBuyModalError(api.extractApiErrorMessage(err));
                    } finally {
                      setSubmittingBuyLevel(false);
                    }
                  }}
                  className="min-h-[46px] rounded-[16px] bg-white text-black text-xs font-extrabold hover:bg-neutral-200 cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
                >
                  {submittingBuyLevel ? (
                    <ButtonLoader className="text-black" label="Processing" />
                  ) : (
                    'CONFIRM PURCHASE'
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* PHASE 4 — Additional Perks Section */}
        <section className="space-y-3">
          <div className="px-1">
            <h2 className="font-display text-base font-bold text-white">Additional Perks</h2>
            <p className="text-xs text-neutral-400">
              Identity, Server Tag packs, and advanced customization unlocked with server boosts.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {ADDITIONAL_PERKS_CATALOG.map((perk) => {
              const unlocked = activatedLevel >= perk.requiredLevel;
              return (
                <div
                  key={perk.id}
                  className="rounded-[20px] bg-[#101014] border border-white/15 p-4 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-white">{perk.title}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-neutral-300">
                        Level {perk.requiredLevel} ({perk.requiredBoosts} Boosts)
                      </span>
                    </div>
                    <p className="text-xs text-neutral-400 leading-relaxed">{perk.description}</p>
                  </div>

                  <span
                    className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold ${
                      unlocked
                        ? 'bg-white text-black'
                        : 'bg-black text-neutral-400 border border-white/10'
                    }`}
                  >
                    {unlocked ? 'Unlocked' : 'Locked'}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* PHASE 5 — Server Tag Boost Integration (Strict Preservation + Badge Packs) */}
        <section className="rounded-[22px] bg-[#101014] border border-white/15 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Tag className="w-4 h-4" />
                Server Tag & Custom Badge Packs
              </h3>
              <p className="text-xs text-neutral-400 mt-0.5">
                Custom icons, background colors, and Server Tag sizes are always preserved across boost level changes.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onOpenSoundboardSettings && (
                <button
                  type="button"
                  onClick={onOpenSoundboardSettings}
                  className="h-9 px-3 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  Soundboard ({activeOverview?.usage.soundboardUsed ?? 0}/{activeOverview?.entitlements.maxSoundboardSlots ?? 8})
                </button>
              )}
              {onOpenServerTagSettings && (
                <button
                  type="button"
                  onClick={onOpenServerTagSettings}
                  className="h-9 px-3 rounded-full bg-white text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  Edit Server Tag
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="rounded-[16px] bg-black/70 border border-white/10 px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
            <span className="text-xs text-neutral-400">Live Preserved Server Tag</span>
            {group.server_tag || activeOverview?.serverTagPreserved.server_tag ? (
              <ServerTagBadge
                label={activeOverview?.serverTagPreserved.server_tag ?? group.server_tag}
                serverId={group.id}
                serverName={group.name}
                iconKey={
                  activeOverview?.serverTagPreserved.server_tag_icon_key ?? group.server_tag_icon_key
                }
                iconUrl={
                  activeOverview?.serverTagPreserved.server_tag_icon_url ?? group.server_tag_icon_url
                }
                bgColor={
                  activeOverview?.serverTagPreserved.server_tag_bg_color ?? group.server_tag_bg_color
                }
                textColor={
                  activeOverview?.serverTagPreserved.server_tag_text_color ?? group.server_tag_text_color
                }
                sizeConfig={group.server_tag_size_config ?? null}
                badgePack={currentTagPack}
                size="lg"
              />
            ) : (
              <span className="text-xs text-neutral-500">No Server Tag set yet</span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {SERVER_TAG_BADGE_PACKS.map((pack) => {
              const unlocked = activatedLevel >= pack.requiredLevel;
              const selected = currentTagPack === pack.id;
              return (
                <button
                  key={pack.id}
                  type="button"
                  disabled={savingBadgePack === pack.id}
                  onClick={() => void handleSelectBadgePack(pack.id, pack.requiredLevel)}
                  className={`rounded-[16px] p-3 text-left border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-white text-black border-white'
                      : unlocked
                      ? 'bg-[#16161C] text-white border-white/20 hover:border-white/40'
                      : 'bg-black/60 text-neutral-400 border-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold">{pack.name}</span>
                    {!unlocked && <Lock className="w-3 h-3 shrink-0" />}
                    {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </div>
                  <p
                    className={`text-[11px] mt-1 leading-snug ${
                      selected ? 'text-neutral-700' : 'text-neutral-400'
                    }`}
                  >
                    {pack.requiredLevel === 0
                      ? 'Included Free'
                      : `Requires Level ${pack.requiredLevel} (${pack.requiredBoosts} Boosts)`}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Active Server Entitlements Summary */}
        <section className="rounded-[22px] bg-[#101014] border border-white/15 p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
          <div className="rounded-[16px] bg-black/60 border border-white/10 p-3">
            <div className="text-[11px] text-neutral-400">Emoji Slots</div>
            <div className="text-base font-bold text-white mt-0.5 tabular-nums">
              {activeOverview?.usage.emojiUsed ?? 0} / {activeOverview?.entitlements.maxEmojiSlots ?? 20}
            </div>
          </div>
          <div className="rounded-[16px] bg-black/60 border border-white/10 p-3">
            <div className="text-[11px] text-neutral-400">Sticker Slots</div>
            <div className="text-base font-bold text-white mt-0.5 tabular-nums">
              {activeOverview?.usage.stickerUsed ?? 0} / {activeOverview?.entitlements.maxStickerSlots ?? 5}
            </div>
          </div>
          <div className="rounded-[16px] bg-black/60 border border-white/10 p-3">
            <div className="text-[11px] text-neutral-400">Voice Audio</div>
            <div className="text-base font-bold text-white mt-0.5 tabular-nums">
              {activeOverview?.entitlements.voiceAudioBitrateKbps ?? 64} kbps
            </div>
          </div>
          <div className="rounded-[16px] bg-black/60 border border-white/10 p-3">
            <div className="text-[11px] text-neutral-400">Upload Limit</div>
            <div className="text-base font-bold text-white mt-0.5 tabular-nums">
              {activeOverview?.entitlements.maxUploadMb ?? 25} MB
            </div>
          </div>
        </section>

        {/* Boost Transaction History */}
        <section className="rounded-[22px] bg-[#101014] border border-white/15 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <History className="w-4 h-4" />
              Boost Transaction History
            </h2>
            <span className="text-[11px] text-neutral-400 tabular-nums">
              {recentTransactions.length} entries
            </span>
          </div>
          {recentTransactions.length === 0 ? (
            <div className="rounded-[16px] bg-black/60 border border-white/10 px-4 py-6 text-center text-xs text-neutral-400">
              No boost transactions recorded yet.
            </div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {recentTransactions.slice(0, 25).map((tx) => {
                const coinsSpent =
                  typeof tx.amount_coins === 'number'
                    ? tx.amount_coins
                    : typeof tx.metadata?.coins_spent === 'number'
                      ? Number(tx.metadata.coins_spent)
                      : 0;
                const statusLabel = String(tx.status || 'completed');
                return (
                  <div
                    key={tx.id}
                    className="rounded-[14px] bg-black/70 border border-white/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-white">{formatTxLabel(tx.tx_type)}</span>
                        {tx.server_name ? (
                          <span className="text-[11px] text-neutral-400 truncate max-w-[160px]">
                            • {tx.server_name}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-[10px] text-neutral-500 mt-0.5">
                        {new Date(tx.created_at).toLocaleString()} • {statusLabel}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 tabular-nums">
                      {coinsSpent > 0 ? (
                        <span className="text-[11px] text-neutral-300">
                          -{coinsSpent.toLocaleString()} coins
                        </span>
                      ) : null}
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          tx.boost_delta >= 0
                            ? 'bg-white text-black'
                            : 'bg-white/10 text-neutral-200'
                        }`}
                      >
                        {tx.boost_delta >= 0 ? `+${tx.boost_delta}` : tx.boost_delta} boost
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* PHASE 6 — Bottom Sticky BOOST THIS SERVER Bar */}
      <footer className="shrink-0 px-4 sm:px-6 py-4 border-t border-white/10 bg-[#0A0A0D]/95 backdrop-blur-md">
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <button
            type="button"
            data-testid="boost-this-server-btn"
            onClick={() => openAllocationModal('allocate')}
            className="flex-1 min-h-[50px] rounded-[20px] bg-white text-black font-display text-sm font-bold tracking-wide flex items-center justify-center gap-2 hover:bg-neutral-200 transition-colors cursor-pointer"
          >
            <Zap className="w-4 h-4" />
            BOOST THIS SERVER
          </button>

          {myActiveOnServer > 0 && (
            <button
              type="button"
              onClick={() => openAllocationModal('remove')}
              className="min-h-[50px] px-5 rounded-[20px] bg-[#17171E] border border-white/20 hover:border-white/40 text-xs font-bold text-white cursor-pointer"
            >
              Manage My Boosts ({myActiveOnServer})
            </button>
          )}
        </div>
      </footer>

      {/* Allocation / Reallocation / Remove Modal */}
      {boostModalOpen && (
        <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-[24px] bg-[#111115] border border-white/20 p-5 space-y-4 text-white">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold">
                {confirmStep ? 'Confirm Boost Action' : 'Manage Server Boosts'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setBoostModalOpen(false);
                  setConfirmStep(false);
                }}
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!confirmStep ? (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setModalMode('allocate');
                      setSelectedQty(stats.available > 0 ? 1 : 0);
                    }}
                    className={`min-h-[40px] rounded-[12px] text-xs font-bold border cursor-pointer ${
                      modalMode === 'allocate'
                        ? 'bg-white text-black border-white'
                        : 'bg-black text-neutral-300 border-white/15'
                    }`}
                  >
                    Allocate ({stats.available})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setModalMode('remove');
                      setSelectedQty(myActiveOnServer > 0 ? 1 : 0);
                    }}
                    className={`min-h-[40px] rounded-[12px] text-xs font-bold border cursor-pointer ${
                      modalMode === 'remove'
                        ? 'bg-white text-black border-white'
                        : 'bg-black text-neutral-300 border-white/15'
                    }`}
                  >
                    Remove ({myActiveOnServer})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setModalMode('reallocate');
                      if (otherServerAllocations.length > 0 && !sourceGroupId) {
                        setSourceGroupId(otherServerAllocations[0].conversation_id);
                      }
                      setSelectedQty(otherServerAllocations.length > 0 ? 1 : 0);
                    }}
                    className={`min-h-[40px] rounded-[12px] text-xs font-bold border cursor-pointer ${
                      modalMode === 'reallocate'
                        ? 'bg-white text-black border-white'
                        : 'bg-black text-neutral-300 border-white/15'
                    }`}
                  >
                    Move ({otherServerAllocations.reduce((s, a) => s + a.quantity, 0)})
                  </button>
                </div>

                {modalMode === 'reallocate' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-neutral-300">
                      Move Boosts From Server
                    </label>
                    {otherServerAllocations.length === 0 ? (
                      <div className="rounded-[14px] bg-black border border-white/10 p-3 text-xs text-neutral-400">
                        You do not have active boosts on any other server to move.
                      </div>
                    ) : (
                      <select
                        value={sourceGroupId}
                        onChange={(e) => {
                          setSourceGroupId(e.target.value);
                          setSelectedQty(1);
                        }}
                        className="w-full min-h-[44px] px-3 rounded-[14px] bg-black border border-white/20 text-xs text-white focus:outline-none"
                      >
                        {otherServerAllocations.map((alloc) => (
                          <option key={alloc.conversation_id} value={alloc.conversation_id}>
                            {alloc.server_name} ({alloc.quantity} active)
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                <div className="rounded-[16px] bg-black/70 border border-white/15 p-4 flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-white">Boost Quantity</div>
                    <div className="text-[11px] text-neutral-400 mt-0.5">
                      Max allowed: {maxModalQty}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={selectedQty <= 1}
                      onClick={() => setSelectedQty((q) => Math.max(1, q - 1))}
                      className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-35 flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="w-8 text-center font-display text-xl font-bold tabular-nums">
                      {selectedQty}
                    </span>
                    <button
                      type="button"
                      disabled={selectedQty >= maxModalQty}
                      onClick={() => setSelectedQty((q) => Math.min(maxModalQty, q + 1))}
                      className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-35 flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {modalMode === 'allocate' && stats.available === 0 && (
                  <div className="rounded-[16px] bg-[#181820] border border-white/15 p-3.5 space-y-2.5">
                    <p className="text-xs text-neutral-300">
                      You have 0 Available boost credits. Purchase a boost for{' '}
                      {unitCoinPrice.toLocaleString()} FLICK Coins (Balance:{' '}
                      {(stats.coinBalance ?? 0).toLocaleString()}).
                    </p>
                    <button
                      type="button"
                      disabled={acquiringCoins || (stats.coinBalance ?? 0) < unitCoinPrice}
                      onClick={() => void handleAcquireWithCoins()}
                      className="w-full min-h-[42px] rounded-[12px] bg-white text-black text-xs font-bold cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
                    >
                      {acquiringCoins ? (
                        <ButtonLoader className="text-black" label="Acquiring" />
                      ) : (
                        `Acquire 1 Boost (${unitCoinPrice.toLocaleString()} Coins)`
                      )}
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  disabled={selectedQty < 1 || selectedQty > maxModalQty}
                  onClick={() => setConfirmStep(true)}
                  className="w-full min-h-[48px] rounded-[16px] bg-white text-black text-xs font-bold hover:bg-neutral-200 disabled:opacity-40 cursor-pointer"
                >
                  Continue
                </button>
              </>
            ) : (
              <div className="space-y-4">
                <div className="rounded-[18px] bg-black border border-white/15 p-4 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-neutral-400">Action</span>
                    <span className="font-bold text-white capitalize">
                      {modalMode === 'allocate'
                        ? 'Allocate Boosts'
                        : modalMode === 'remove'
                        ? 'Remove Boosts'
                        : 'Move Boosts'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-400">Server</span>
                    <span className="font-bold text-white">{group.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-400">Quantity</span>
                    <span className="font-bold text-white tabular-nums">{selectedQty}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setConfirmStep(false)}
                    className="min-h-[46px] rounded-[15px] bg-[#1A1A20] border border-white/20 text-xs font-bold text-white cursor-pointer"
                  >
                    CANCEL
                  </button>
                  <button
                    type="button"
                    disabled={submittingBoost}
                    onClick={() => void handleConfirmBoostOperation()}
                    className="min-h-[46px] rounded-[15px] bg-white text-black text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {submittingBoost ? 'Processing...' : 'CONFIRM'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* PHASE 8 — Animated Level Activation Popup */}
      {activatedPopupLevel && (
        <div
          data-testid="boost-level-activated-popup"
          className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-[28px] bg-[#121217] border border-white/30 p-6 text-center space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="w-16 h-16 mx-auto rounded-3xl bg-white text-black flex items-center justify-center shadow-[0_0_32px_rgba(255,255,255,0.28)]">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <div className="text-xs font-bold uppercase tracking-widest text-neutral-400">
                Level {activatedPopupLevel}
              </div>
              <h3 className="font-display text-2xl font-bold text-white">Successfully!</h3>
              <p className="text-sm font-medium text-neutral-200">Server Boost Level Activated.</p>
            </div>
            <div className="rounded-[16px] bg-black/70 border border-white/10 p-3 text-left space-y-1">
              {BOOST_LEVEL_CONFIGS.find((l) => l.level === activatedPopupLevel)
                ?.perks.slice(0, 4)
                .map((p) => (
                  <div key={p.id} className="text-xs text-neutral-300 flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                    <span>{p.label}</span>
                  </div>
                ))}
            </div>
            <button
              type="button"
              onClick={() => setActivatedPopupLevel(null)}
              className="w-full min-h-[46px] rounded-[16px] bg-white text-black text-xs font-bold hover:bg-neutral-200 cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
      {/* Boost A Server (Any Joined Server) 2-Step Modal */}
      {pickServerOpen && (
        <div
          className="fixed inset-0 z-[65] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Boost a Server"
        >
          <div className="w-full max-w-md max-h-[85vh] rounded-[24px] bg-[#0D0D10] border border-white/20 p-5 flex flex-col gap-4 text-white overflow-hidden">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold">
                  {pickedServer ? 'Confirm Server Boost' : 'Select a Server to Boost'}
                </h3>
                <p className="text-[11px] text-neutral-400">
                  {pickedServer
                    ? 'Review cost before confirming activation.'
                    : 'Choose any joined server using its real logo & name.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (submittingQuickBoost) return;
                  setPickServerOpen(false);
                  setPickedServerId(null);
                }}
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!pickedServer ? (
              <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                {loadingEligibleServers ? (
                  <FullPageLoader label="Loading your joined servers…" className="min-h-[160px]" />
                ) : eligibleServersError ? (
                  <InlineRetryError
                    message={eligibleServersError}
                    onRetry={() => void openBoostAServerModal()}
                  />
                ) : eligibleServers.length === 0 ? (
                  <div className="rounded-2xl border border-white/10 bg-black p-6 text-center text-xs text-neutral-400">
                    Join a server first to boost it.
                  </div>
                ) : (
                  eligibleServers.map((srv) => (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => {
                        setPickedServerId(srv.id);
                        setQuickBoostError(null);
                        setQuickPaymentSource(stats.available > 0 ? 'credit' : 'coins');
                        setQuickQty(1);
                      }}
                      className="w-full rounded-2xl border border-white/12 bg-black/80 hover:border-white/40 p-3 flex items-center justify-between gap-3 text-left transition cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl overflow-hidden bg-[#16161C] border border-white/10 shrink-0 flex items-center justify-center">
                          <ServerIcon
                            serverId={srv.id}
                            serverName={srv.name}
                            customIconUrl={srv.icon_url}
                            className="w-full h-full flex items-center justify-center"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-white truncate">{srv.name}</div>
                          <div className="text-[11px] text-neutral-400 tabular-nums">
                            {srv.boost_count} boosts • Level {srv.activated_boost_level} active
                          </div>
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-neutral-400 shrink-0" />
                    </button>
                  ))
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-2xl border border-white/15 bg-black p-3.5 flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl overflow-hidden bg-[#16161C] border border-white/15 shrink-0 flex items-center justify-center">
                    <ServerIcon
                      serverId={pickedServer.id}
                      serverName={pickedServer.name}
                      customIconUrl={pickedServer.icon_url}
                      className="w-full h-full flex items-center justify-center"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">{pickedServer.name}</div>
                    <div className="text-[11px] text-neutral-400 tabular-nums">
                      Currently {pickedServer.boost_count} boosts (Level {pickedServer.activated_boost_level})
                    </div>
                  </div>
                </div>

                {/* Payment Source: Free Boost Credit vs 10,000 Coins */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={stats.available < 1}
                    onClick={() => {
                      setQuickPaymentSource('credit');
                      setQuickQty(1);
                    }}
                    className={`rounded-2xl border p-3 text-left transition cursor-pointer disabled:opacity-40 ${
                      quickPaymentSource === 'credit'
                        ? 'border-white bg-white text-black'
                        : 'border-white/15 bg-black text-white'
                    }`}
                  >
                    <div className="text-xs font-extrabold">Free Boost Credit</div>
                    <div
                      className={`text-[11px] mt-0.5 tabular-nums ${
                        quickPaymentSource === 'credit' ? 'text-neutral-700' : 'text-neutral-400'
                      }`}
                    >
                      0 Coins • {stats.available} left
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickPaymentSource('coins');
                      setQuickQty(1);
                    }}
                    className={`rounded-2xl border p-3 text-left transition cursor-pointer ${
                      quickPaymentSource === 'coins'
                        ? 'border-white bg-white text-black'
                        : 'border-white/15 bg-black text-white'
                    }`}
                  >
                    <div className="text-xs font-extrabold">FLICK Coins</div>
                    <div
                      className={`text-[11px] mt-0.5 tabular-nums ${
                        quickPaymentSource === 'coins' ? 'text-neutral-700' : 'text-neutral-400'
                      }`}
                    >
                      {unitCoinPrice.toLocaleString()} / boost
                    </div>
                  </button>
                </div>

                <div className="rounded-2xl border border-white/12 bg-black p-3.5 flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-white">Boost Quantity</div>
                    <div className="text-[11px] text-neutral-400 tabular-nums">
                      Total cost:{' '}
                      <strong className="text-white">
                        {quickPaymentSource === 'credit'
                          ? `${quickQty} Credit (0 Coins)`
                          : `${(quickQty * unitCoinPrice).toLocaleString()} Coins`}
                      </strong>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={quickQty <= 1}
                      onClick={() => setQuickQty((q) => Math.max(1, q - 1))}
                      className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-35 flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-6 text-center text-sm font-bold tabular-nums">{quickQty}</span>
                    <button
                      type="button"
                      disabled={
                        quickPaymentSource === 'credit'
                          ? quickQty >= stats.available
                          : (stats.coinBalance ?? 0) < (quickQty + 1) * unitCoinPrice || quickQty >= 10
                      }
                      onClick={() => setQuickQty((q) => q + 1)}
                      className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-35 flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {quickBoostError && (
                  <div className="rounded-xl border border-white/25 bg-white/10 px-3 py-2 text-xs text-white">
                    {quickBoostError}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={submittingQuickBoost}
                    onClick={() => setPickedServerId(null)}
                    className="min-h-[46px] rounded-[15px] bg-[#1A1A20] border border-white/20 text-xs font-bold text-white cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={
                      submittingQuickBoost ||
                      (quickPaymentSource === 'credit'
                        ? stats.available < quickQty
                        : (stats.coinBalance ?? 0) < quickQty * unitCoinPrice)
                    }
                    onClick={() => void handleConfirmQuickBoost()}
                    className="min-h-[46px] rounded-[15px] bg-white text-black text-xs font-extrabold cursor-pointer disabled:opacity-40 inline-flex items-center justify-center gap-2"
                  >
                    {submittingQuickBoost ? (
                      <ButtonLoader className="text-black" label="Boosting" />
                    ) : (
                      'CONFIRM BOOST'
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
