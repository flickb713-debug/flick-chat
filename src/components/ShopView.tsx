import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Coins,
  Flame,
  Lock,
  Pause,
  Play,
  ShoppingBag,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  DEFAULT_AVATAR_DECORATIONS,
  DEFAULT_PROFILE_EFFECTS,
  FIRE_AURA_DECORATION_ID,
} from '../data/shopCatalog';
import { isSafeMediaUrl } from '../lib/validation';
import type { AvatarDecoration, Profile, ProfileEffect } from '../types/flick';
import { AnimatedAvatarDecoration } from './AnimatedAvatarDecoration';
import { Avatar } from './Avatar';
import { ProfileEffectOverlay } from './ProfileEffectOverlay';

export type ShopSubView = 'home' | 'all_decorations' | 'detail' | 'effects';

interface ShopViewProps {
  profile: Profile;
  catalog: AvatarDecoration[];
  profileEffectsCatalog?: ProfileEffect[];
  coins: number;
  ownedDecorationIds: string[];
  ownedProfileEffectIds?: string[];
  equippedDecorationId: string | null;
  equippedProfileEffectId?: string | null;
  lastCoinClaimAt: string | null;
  reducedMotion: boolean;
  initialView?: ShopSubView;
  initialDecorationId?: string | null;
  initialEffectId?: string | null;
  onClose: () => void;
  onPurchase: (decorationId: string) => Promise<void>;
  onEquip: (decorationId: string | null) => Promise<void>;
  onPurchaseProfileEffect?: (effectId: string) => Promise<void>;
  onEquipProfileEffect?: (effectId: string | null) => Promise<void>;
  onClaimCoins: () => Promise<{ awarded: number; coins: number; nextClaimAt: string }>;
}

const CoinEmblem: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <span
    aria-hidden="true"
    className={`inline-flex items-center justify-center rounded-full bg-gradient-to-br from-amber-300 via-amber-400 to-amber-600 text-black shadow-[0_0_10px_rgba(245,158,11,0.45)] shrink-0 ${className}`}
  >
    <Coins className="w-[62%] h-[62%] stroke-[2.4]" />
  </span>
);

function getClaimCooldownRemainingMs(lastClaimAt: string | null): number {
  if (!lastClaimAt) return 0;
  const parsed = Date.parse(lastClaimAt);
  if (!Number.isFinite(parsed)) return 0;
  const cooldownMs = 12 * 60 * 60 * 1000;
  return Math.max(0, parsed + cooldownMs - Date.now());
}

function formatDurationShort(ms: number): string {
  const totalMinutes = Math.ceil(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) return `${minutes}m`;
  return `${hours}h ${minutes}m`;
}

export const ShopView: React.FC<ShopViewProps> = ({
  profile,
  catalog,
  profileEffectsCatalog = DEFAULT_PROFILE_EFFECTS,
  coins,
  ownedDecorationIds,
  ownedProfileEffectIds = [],
  equippedDecorationId,
  equippedProfileEffectId = null,
  lastCoinClaimAt,
  reducedMotion,
  initialView = 'home',
  initialEffectId = null,
  onClose,
  onPurchase,
  onEquip,
  onPurchaseProfileEffect,
  onEquipProfileEffect,
  onClaimCoins,
}) => {
  const fireAura = useMemo(() => {
    const match = catalog.find((d) => d.id === FIRE_AURA_DECORATION_ID);
    return match ? { ...match, name: 'FIRE AURA' } : DEFAULT_AVATAR_DECORATIONS[0];
  }, [catalog]);

  const effectsCatalog = useMemo(
    () => (profileEffectsCatalog.length > 0 ? profileEffectsCatalog : DEFAULT_PROFILE_EFFECTS),
    [profileEffectsCatalog]
  );

  const [subView, setSubView] = useState<'home' | 'detail' | 'effects'>(
    initialView === 'detail' ? 'detail' : initialView === 'effects' ? 'effects' : 'home'
  );
  const [selectedEffectId, setSelectedEffectId] = useState<string>(
    () =>
      initialEffectId ||
      equippedProfileEffectId ||
      effectsCatalog[0]?.id ||
      DEFAULT_PROFILE_EFFECTS[0].id
  );
  const [previewAnimated, setPreviewAnimated] = useState(!reducedMotion);
  const [busyAction, setBusyAction] = useState<'buy' | 'equip' | 'claim' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [coinModalOpen, setCoinModalOpen] = useState(false);

  useEffect(() => {
    setSubView(
      initialView === 'detail' ? 'detail' : initialView === 'effects' ? 'effects' : 'home'
    );
  }, [initialView]);

  useEffect(() => {
    if (initialEffectId && effectsCatalog.some((e) => e.id === initialEffectId)) {
      setSelectedEffectId(initialEffectId);
    }
  }, [initialEffectId, effectsCatalog]);

  const isOwned = useMemo(
    () =>
      ownedDecorationIds.includes(FIRE_AURA_DECORATION_ID) ||
      ownedDecorationIds.includes('fire_aura'),
    [ownedDecorationIds]
  );

  const isEquipped =
    equippedDecorationId === FIRE_AURA_DECORATION_ID || equippedDecorationId === 'fire_aura';

  const selectedEffect = useMemo(
    () => effectsCatalog.find((e) => e.id === selectedEffectId) ?? effectsCatalog[0],
    [effectsCatalog, selectedEffectId]
  );

  const isEffectOwned = ownedProfileEffectIds.includes(selectedEffect.id);
  const isEffectEquipped = equippedProfileEffectId === selectedEffect.id;

  const claimRemainingMs = getClaimCooldownRemainingMs(lastCoinClaimAt);

  const handleBack = () => {
    setFeedback(null);
    if (subView === 'detail') {
      setSubView('home');
      return;
    }
    onClose();
  };

  const handleBuy = async () => {
    setFeedback(null);
    if (isOwned) {
      setFeedback({ type: 'error', text: 'You already own FIRE AURA.' });
      return;
    }
    if (coins < fireAura.price_coins) {
      setFeedback({
        type: 'error',
        text: `Insufficient Coins. You need ${fireAura.price_coins - coins} more Coins.`,
      });
      return;
    }
    setBusyAction('buy');
    try {
      await onPurchase(fireAura.id);
      setFeedback({
        type: 'success',
        text: 'FIRE AURA unlocked! Equip it now to light up your avatar everywhere in FLICK CHAT.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to complete purchase.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleEquip = async (decorationId: string | null) => {
    setFeedback(null);
    setBusyAction('equip');
    try {
      await onEquip(decorationId);
      setFeedback({
        type: 'success',
        text: decorationId
          ? 'FIRE AURA equipped across your profile, chats, and group rosters.'
          : 'FIRE AURA unequipped.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update equipped decoration.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleBuyEffect = async () => {
    if (!onPurchaseProfileEffect) return;
    setFeedback(null);
    if (isEffectOwned) {
      setFeedback({ type: 'error', text: `You already own ${selectedEffect.name}.` });
      return;
    }
    if (coins < selectedEffect.price_coins) {
      setFeedback({
        type: 'error',
        text: `Insufficient Coins. You need ${selectedEffect.price_coins - coins} more Coins.`,
      });
      return;
    }
    setBusyAction('buy');
    try {
      await onPurchaseProfileEffect(selectedEffect.id);
      setFeedback({
        type: 'success',
        text: `${selectedEffect.name} unlocked! Equip it now to animate your profile card everywhere in FLICK CHAT.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to complete profile effect purchase.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleEquipEffect = async (effectId: string | null) => {
    if (!onEquipProfileEffect) return;
    setFeedback(null);
    setBusyAction('equip');
    try {
      await onEquipProfileEffect(effectId);
      setFeedback({
        type: 'success',
        text: effectId
          ? `${selectedEffect.name} is now equipped on your FLICK CHAT profile.`
          : 'Profile effect unequipped.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update equipped profile effect.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleClaimDailyCoins = async () => {
    setFeedback(null);
    setBusyAction('claim');
    try {
      const result = await onClaimCoins();
      setFeedback({
        type: 'success',
        text: `+${result.awarded} Coins claimed! Balance: ${result.coins} Coins.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to claim coins right now.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const renderPrimaryActions = () => {
    if (isOwned) {
      if (isEquipped) {
        return (
          <div className="space-y-3 w-full">
            <div className="w-full min-h-[50px] px-5 rounded-full bg-[#190A0D] border border-[#DC2626] text-white font-bold text-sm flex items-center justify-center gap-2">
              <Check className="w-4 h-4 text-[#EF4444]" />
              <span>Currently Equipped</span>
            </div>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleEquip(null)}
              className="w-full min-h-[46px] px-5 rounded-full bg-[#16161C] hover:bg-[#202028] border border-white/10 text-xs font-bold text-[#E4E4E7] cursor-pointer press-scale disabled:opacity-50"
            >
              {busyAction === 'equip' ? 'Updating...' : 'Unequip Decoration'}
            </button>
          </div>
        );
      }
      return (
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void handleEquip(fireAura.id)}
          className="w-full min-h-[52px] px-6 rounded-full bg-[#DC2626] hover:bg-[#EF4444] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer press-scale shadow-[0_10px_28px_-10px_rgba(220,38,38,0.85)] disabled:opacity-50"
        >
          <Sparkles className="w-4 h-4" />
          <span>{busyAction === 'equip' ? 'Equipping...' : 'Equip FIRE AURA'}</span>
        </button>
      );
    }

    if (coins >= fireAura.price_coins) {
      return (
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void handleBuy()}
          className="w-full min-h-[52px] px-6 rounded-full bg-[#DC2626] hover:bg-[#EF4444] text-white font-bold text-sm flex items-center justify-center gap-2.5 cursor-pointer press-scale shadow-[0_10px_28px_-10px_rgba(220,38,38,0.85)] disabled:opacity-50"
        >
          <CoinEmblem className="w-5 h-5" />
          <span>
            {busyAction === 'buy'
              ? 'Completing Purchase...'
              : `Buy for ${fireAura.price_coins} Coins`}
          </span>
        </button>
      );
    }

    return (
      <div className="space-y-3 w-full">
        <div className="p-4 rounded-2xl bg-[#1A0B0D] border border-[#DC2626]/45 flex items-start gap-3">
          <Lock className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
          <div className="text-xs text-[#FCA5A5] space-y-1">
            <p className="font-bold text-white">Insufficient Coins</p>
            <p>
              You need{' '}
              <span className="font-mono-tabular font-bold text-white">
                {fireAura.price_coins - coins}
              </span>{' '}
              more Coins to unlock {fireAura.name}.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setCoinModalOpen(true)}
          className="w-full min-h-[50px] px-6 rounded-full bg-white hover:bg-white/90 text-black font-bold text-sm flex items-center justify-center gap-2 cursor-pointer press-scale"
        >
          <CoinEmblem className="w-5 h-5" />
          <span>Get More Coins</span>
        </button>
      </div>
    );
  };

  const renderEffectActions = () => {
    if (isEffectOwned) {
      if (isEffectEquipped) {
        return (
          <div className="space-y-3 w-full">
            <div className="w-full min-h-[50px] px-5 rounded-full bg-[#190A0D] border border-[#DC2626] text-white font-bold text-sm flex items-center justify-center gap-2">
              <Check className="w-4 h-4 text-[#EF4444]" />
              <span>Currently Equipped</span>
            </div>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleEquipEffect(null)}
              className="w-full min-h-[46px] px-5 rounded-full bg-[#16161C] hover:bg-[#202028] border border-white/10 text-xs font-bold text-[#E4E4E7] cursor-pointer press-scale disabled:opacity-50"
            >
              {busyAction === 'equip' ? 'Updating...' : 'Unequip Effect'}
            </button>
          </div>
        );
      }
      return (
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void handleEquipEffect(selectedEffect.id)}
          className="w-full min-h-[52px] px-6 rounded-full bg-[#DC2626] hover:bg-[#EF4444] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer press-scale shadow-[0_10px_28px_-10px_rgba(220,38,38,0.85)] disabled:opacity-50"
        >
          <Wand2 className="w-4 h-4" />
          <span>{busyAction === 'equip' ? 'Equipping...' : `Equip ${selectedEffect.name}`}</span>
        </button>
      );
    }

    if (coins >= selectedEffect.price_coins) {
      return (
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void handleBuyEffect()}
          className="w-full min-h-[52px] px-6 rounded-full bg-[#DC2626] hover:bg-[#EF4444] text-white font-bold text-sm flex items-center justify-center gap-2.5 cursor-pointer press-scale shadow-[0_10px_28px_-10px_rgba(220,38,38,0.85)] disabled:opacity-50"
        >
          <CoinEmblem className="w-5 h-5" />
          <span>
            {busyAction === 'buy'
              ? 'Completing Purchase...'
              : `Buy for ${selectedEffect.price_coins} Coins`}
          </span>
        </button>
      );
    }

    return (
      <div className="space-y-3 w-full">
        <div className="p-4 rounded-2xl bg-[#1A0B0D] border border-[#DC2626]/45 flex items-start gap-3">
          <Lock className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
          <div className="text-xs text-[#FCA5A5] space-y-1">
            <p className="font-bold text-white">Insufficient Coins</p>
            <p>
              You need{' '}
              <span className="font-mono-tabular font-bold text-white">
                {selectedEffect.price_coins - coins}
              </span>{' '}
              more Coins to unlock {selectedEffect.name}.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setCoinModalOpen(true)}
          className="w-full min-h-[50px] px-6 rounded-full bg-white hover:bg-white/90 text-black font-bold text-sm flex items-center justify-center gap-2 cursor-pointer press-scale"
        >
          <CoinEmblem className="w-5 h-5" />
          <span>Get More Coins</span>
        </button>
      </div>
    );
  };

  return (
    <div className="flex-1 h-full flex flex-col bg-[#050505] text-white overflow-hidden">
      {/* Top Sticky Shop Header */}
      <header className="px-4 sm:px-6 py-3.5 bg-[#08080B]/95 border-b border-white/[0.07] flex items-center justify-between gap-3 shrink-0 pt-safe backdrop-blur-md">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={handleBack}
            aria-label="Go back"
            className="min-h-[44px] min-w-[44px] rounded-full bg-[#121217] border border-white/[0.09] hover:border-white/30 flex items-center justify-center text-white cursor-pointer press-scale shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-[#DC2626] shrink-0" />
              <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight truncate">
                FLICK Shop
              </h1>
            </div>
            <p className="text-[11px] text-[#8E8E98] truncate">
              {subView === 'effects'
                ? 'Profile Effects · Animated Card Overlays'
                : 'Avatar Decoration · Exclusive Release'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setCoinModalOpen(true)}
          aria-label="Open Coin Balance and Get More Coins"
          className="min-h-[44px] px-4 rounded-full bg-[#121217] hover:bg-[#191920] border border-white/[0.09] hover:border-[#DC2626]/60 flex items-center gap-2 cursor-pointer press-scale shrink-0"
        >
          <CoinEmblem className="w-5 h-5" />
          <span className="font-mono-tabular text-sm font-bold text-white">{coins}</span>
          <span className="hidden sm:inline text-xs font-semibold text-[#EF4444]">+ Get</span>
        </button>
      </header>

      {/* Main Scrollable Area */}
      <div className="flex-1 smooth-scroll-y px-4 sm:px-6 py-5 pb-28">
        <div className="max-w-4xl mx-auto">
          {/* Discord-Style Rounded Navigation Container */}
          <nav
            aria-label="Shop navigation"
            className="mb-6 rounded-full bg-[#0E0E13] border border-white/[0.08] p-1.5 flex items-center gap-1.5 overflow-x-auto smooth-scroll-x shadow-[0_14px_32px_-18px_rgba(0,0,0,0.95)]"
          >
            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setSubView('home');
              }}
              aria-current={subView === 'home' ? 'page' : undefined}
              className={`min-h-[44px] px-4 sm:px-5 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer press-scale shrink-0 whitespace-nowrap ${
                subView === 'home'
                  ? 'bg-[#DC2626] text-white shadow-[0_8px_20px_-8px_rgba(220,38,38,0.85)]'
                  : 'text-[#D4D4D8] hover:text-white hover:bg-[#17171E]'
              }`}
            >
              <Flame className="w-4 h-4 shrink-0" />
              <span>Avatar Decoration</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setSubView('effects');
              }}
              aria-current={subView === 'effects' ? 'page' : undefined}
              className={`min-h-[44px] px-4 sm:px-5 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer press-scale shrink-0 whitespace-nowrap ${
                subView === 'effects'
                  ? 'bg-[#DC2626] text-white shadow-[0_8px_20px_-8px_rgba(220,38,38,0.85)]'
                  : 'text-[#D4D4D8] hover:text-white hover:bg-[#17171E]'
              }`}
            >
              <Wand2 className="w-4 h-4 shrink-0" />
              <span>Profile Effects</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setSubView('detail');
              }}
              aria-current={subView === 'detail' ? 'page' : undefined}
              className={`min-h-[44px] px-4 sm:px-5 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer press-scale shrink-0 whitespace-nowrap ${
                subView === 'detail'
                  ? 'bg-[#DC2626] text-white shadow-[0_8px_20px_-8px_rgba(220,38,38,0.85)]'
                  : 'text-[#D4D4D8] hover:text-white hover:bg-[#17171E]'
              }`}
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>Live Preview</span>
            </button>

            <button
              type="button"
              onClick={() => setCoinModalOpen(true)}
              className={`min-h-[44px] px-4 sm:px-5 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer press-scale shrink-0 whitespace-nowrap ml-auto ${
                coinModalOpen
                  ? 'bg-[#DC2626] text-white shadow-[0_8px_20px_-8px_rgba(220,38,38,0.85)]'
                  : 'text-[#D4D4D8] hover:text-white hover:bg-[#17171E]'
              }`}
            >
              <Coins className="w-4 h-4 shrink-0 text-amber-400" />
              <span>Get Coins</span>
            </button>
          </nav>

          {feedback && (
            <div
              role="status"
              className={`mb-5 p-4 rounded-2xl border flex items-center justify-between gap-3 text-xs sm:text-sm ${
                feedback.type === 'success'
                  ? 'bg-[#10B981]/10 border-[#10B981]/40 text-white'
                  : 'bg-[#DC2626]/12 border-[#DC2626]/50 text-[#FCA5A5]'
              }`}
            >
              <span>{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                aria-label="Dismiss notification"
                className="p-1.5 rounded-full text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <AnimatePresence mode="wait">
            {subView === 'home' && (
              <motion.div
                key="shop-fire-aura-card"
                initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -8 }}
                transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
              >
                {/* Single Exclusive FIRE AURA Card */}
                <section
                  aria-label="Avatar Decoration"
                  className="rounded-[28px] border border-white/[0.08] bg-gradient-to-br from-[#140709] via-[#0D0D11] to-[#08080A] p-6 sm:p-8 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.9)]"
                >
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-7 items-center">
                    {/* Accurate Live Avatar + Fire Aura Preview */}
                    <div className="md:col-span-5 rounded-3xl bg-[#09090C] border border-white/[0.07] p-6 sm:p-8 flex flex-col items-center justify-center gap-4">
                      <div className="py-2 flex items-center justify-center">
                        <AnimatedAvatarDecoration
                          avatarUrl={profile.avatar_url}
                          decorationId={fireAura.id}
                          name={profile.display_name}
                          size={140}
                          animated={!reducedMotion && previewAnimated}
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => setPreviewAnimated((v) => !v)}
                        className="min-h-[38px] px-4 rounded-full bg-[#15151B] hover:bg-[#1D1D25] border border-white/[0.08] text-xs font-semibold text-white/90 hover:text-white flex items-center gap-1.5 cursor-pointer press-scale"
                      >
                        {previewAnimated ? (
                          <>
                            <Pause className="w-3.5 h-3.5 text-[#EF4444]" />
                            <span>Pause Motion</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3.5 h-3.5 text-[#EF4444]" />
                            <span>Animate</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Fire Aura Info + Purchase & Equip Controls */}
                    <div className="md:col-span-7 flex flex-col justify-between gap-6">
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A1A1AA]">
                          <span className="font-semibold text-[#EF4444]">
                            Avatar Decoration · Mythic
                          </span>
                          {isEquipped ? (
                            <span className="font-semibold text-[#EF4444]">Equipped</span>
                          ) : isOwned ? (
                            <span className="font-semibold text-white">Owned</span>
                          ) : null}
                        </div>

                        <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                          {fireAura.name}
                        </h2>

                        <p className="text-sm text-[#B3B3BD] leading-relaxed">
                          {fireAura.description}
                        </p>
                      </div>

                      {/* Price & Balance */}
                      <div className="rounded-2xl bg-[#09090C] border border-white/[0.07] p-4 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-xs text-[#8E8E98]">Price</p>
                          <div className="mt-1 flex items-center gap-2 font-mono-tabular text-lg font-bold text-white">
                            <CoinEmblem className="w-5 h-5" />
                            <span>{fireAura.price_coins} Coins</span>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-xs text-[#8E8E98]">Your Balance</p>
                          <p className="mt-1 font-mono-tabular text-base font-bold text-white">
                            {coins} Coins
                          </p>
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        {renderPrimaryActions()}
                        <button
                          type="button"
                          onClick={() => setSubView('detail')}
                          className="w-full min-h-[44px] px-5 rounded-full bg-transparent hover:bg-white/[0.05] border border-white/[0.09] text-xs font-semibold text-[#D4D4D8] hover:text-white cursor-pointer transition-colors"
                        >
                          Open Full-Screen Preview
                        </button>
                      </div>
                    </div>
                  </div>
                </section>
              </motion.div>
            )}

            {subView === 'effects' && (
              <motion.div
                key="shop-profile-effects"
                initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -8 }}
                transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-6"
              >
                {/* Live Full-Profile Interactive Effect Stage + Action Column */}
                <section
                  aria-label="Profile Effects Showcase"
                  className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
                >
                  {/* Full Profile Card Animated Live Preview */}
                  <div className="lg:col-span-6 space-y-3">
                    <div className="relative rounded-[28px] bg-[#0D0D12] border border-white/[0.1] overflow-hidden shadow-[0_24px_60px_-24px_rgba(0,0,0,0.95)]">
                      <ProfileEffectOverlay
                        effectId={selectedEffect.id}
                        animated={!reducedMotion && previewAnimated}
                        className="z-20"
                      />

                      <div className="relative h-36 sm:h-40 w-full bg-[#07070A] overflow-hidden">
                        {isSafeMediaUrl(profile.banner_url) ? (
                          <img
                            src={profile.banner_url!}
                            alt="Profile preview banner"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover opacity-85"
                          />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-[#1B1B22] via-[#0B0B10] to-[#DC2626]/30" />
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-[#0D0D12] via-black/30 to-transparent" />

                        <button
                          type="button"
                          onClick={() => setPreviewAnimated((v) => !v)}
                          className="relative z-30 m-3 ml-auto min-h-[36px] px-3.5 rounded-full bg-black/75 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                        >
                          {previewAnimated ? (
                            <>
                              <Pause className="w-3.5 h-3.5 text-[#EF4444]" />
                              <span>Pause</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-3.5 h-3.5 text-[#EF4444]" />
                              <span>Animate</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div className="relative z-10 px-6 pb-6 flex flex-col items-center text-center">
                        <div className="-mt-12 rounded-full p-1.5 bg-[#0D0D12] shadow-2xl">
                          <Avatar
                            src={profile.avatar_url}
                            name={profile.display_name}
                            size="xl"
                            shape="circle"
                            status={profile.status}
                            showStatus
                            decorationId={equippedDecorationId}
                          />
                        </div>
                        <h3 className="mt-2.5 font-display text-xl font-bold text-white truncate max-w-full">
                          {profile.display_name}
                        </h3>
                        {profile.username && (
                          <p className="text-xs font-mono-tabular text-[#A1A1AA]">
                            @{profile.username}
                          </p>
                        )}
                        <p className="mt-2.5 text-xs text-[#D4D4D8] line-clamp-2 max-w-xs">
                          {profile.bio?.trim() || 'Live profile effect preview on your FLICK CHAT profile card.'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Selected Profile Effect Details + Purchase / Equip */}
                  <div className="lg:col-span-6 rounded-[28px] bg-[#0D0D11] border border-white/[0.08] p-6 sm:p-7 space-y-5">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span
                          className="font-semibold"
                          style={{ color: selectedEffect.accent_color || '#EF4444' }}
                        >
                          Profile Effect · {selectedEffect.rarity}
                        </span>
                        {isEffectEquipped ? (
                          <span className="font-semibold text-[#EF4444]">Equipped</span>
                        ) : isEffectOwned ? (
                          <span className="font-semibold text-white">Owned</span>
                        ) : null}
                      </div>

                      <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                        {selectedEffect.name}
                      </h2>

                      <p className="text-sm text-[#B3B3BD] leading-relaxed">
                        {selectedEffect.description}
                      </p>
                    </div>

                    <div className="rounded-2xl bg-[#08080B] border border-white/[0.07] p-4 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-xs text-[#8E8E98]">Price</p>
                        <div className="mt-1 flex items-center gap-2 font-mono-tabular text-lg font-bold text-white">
                          <CoinEmblem className="w-5 h-5" />
                          <span>{selectedEffect.price_coins} Coins</span>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-[#8E8E98]">Your Balance</p>
                        <p className="mt-1 font-mono-tabular text-base font-bold text-white">
                          {coins} Coins
                        </p>
                      </div>
                    </div>

                    {renderEffectActions()}
                  </div>
                </section>

                {/* Three Animated Profile Effects Selection Grid */}
                <section aria-label="All Profile Effects" className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-base font-bold text-white">
                      Available Profile Effects
                    </h3>
                    <span className="text-xs text-[#8E8E98]">
                      Tap any card to preview live on your profile
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {effectsCatalog.map((eff) => {
                      const active = eff.id === selectedEffect.id;
                      const owned = ownedProfileEffectIds.includes(eff.id);
                      const equipped = equippedProfileEffectId === eff.id;
                      return (
                        <button
                          key={eff.id}
                          type="button"
                          onClick={() => {
                            setFeedback(null);
                            setSelectedEffectId(eff.id);
                          }}
                          className={`group relative rounded-3xl p-4 text-left border overflow-hidden cursor-pointer press-scale transition-all ${
                            active
                              ? 'bg-[#150C10] border-2 border-[#DC2626] shadow-[0_0_24px_-8px_rgba(220,38,38,0.65)]'
                              : 'bg-[#0D0D11] border-white/[0.08] hover:border-white/30'
                          }`}
                        >
                          <div className="relative h-28 rounded-2xl bg-[#070709] border border-white/[0.06] overflow-hidden mb-3">
                            <ProfileEffectOverlay
                              effectId={eff.id}
                              variant="compact"
                              animated={!reducedMotion}
                            />
                            <div className="relative z-10 h-full flex flex-col justify-between p-3">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className="text-[10px] font-bold uppercase tracking-wider"
                                  style={{ color: eff.accent_color || '#EF4444' }}
                                >
                                  {eff.rarity}
                                </span>
                                {equipped ? (
                                  <span className="px-2 py-0.5 rounded-full bg-[#DC2626] text-[10px] font-bold text-white">
                                    Equipped
                                  </span>
                                ) : owned ? (
                                  <span className="px-2 py-0.5 rounded-full bg-white/15 text-[10px] font-bold text-white">
                                    Owned
                                  </span>
                                ) : null}
                              </div>
                              <p className="font-display text-sm font-bold text-white drop-shadow">
                                {eff.name}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs text-[#A1A1AA] line-clamp-1">
                              {eff.badge || eff.category}
                            </span>
                            <span className="font-mono-tabular text-xs font-bold text-white flex items-center gap-1 shrink-0">
                              <CoinEmblem className="w-3.5 h-3.5" />
                              {eff.price_coins}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              </motion.div>
            )}

            {subView === 'detail' && (
              <motion.div
                key="shop-fire-aura-detail"
                initial={reducedMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -8 }}
                transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
              >
                {/* Left Large Animated Stage */}
                <div className="lg:col-span-6 rounded-[28px] bg-gradient-to-b from-[#160709] via-[#0B0B0F] to-[#060608] border border-white/[0.08] p-6 sm:p-10 flex flex-col items-center justify-center gap-6">
                  <div className="w-full flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#EF4444]">
                      Mythic · Fire Aura
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewAnimated((v) => !v)}
                      className="min-h-[38px] px-4 rounded-full bg-[#15151B] border border-white/[0.08] text-xs font-semibold text-white/90 hover:text-white flex items-center gap-1.5 cursor-pointer"
                    >
                      {previewAnimated ? (
                        <>
                          <Pause className="w-3.5 h-3.5 text-[#EF4444]" />
                          <span>Pause Motion</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5 text-[#EF4444]" />
                          <span>Animate</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="py-6 flex items-center justify-center">
                    <AnimatedAvatarDecoration
                      avatarUrl={profile.avatar_url}
                      decorationId={fireAura.id}
                      name={profile.display_name}
                      size="hero"
                      animated={!reducedMotion && previewAnimated}
                    />
                  </div>

                  <div className="text-center space-y-1">
                    <p className="text-sm font-semibold text-white">{profile.display_name}</p>
                    <p className="text-xs text-[#8E8E98]">
                      Matches the exact decoration rendered on your profile and chats
                    </p>
                  </div>
                </div>

                {/* Right Purchase / Equip Column */}
                <div className="lg:col-span-6 rounded-[28px] bg-[#0D0D11] border border-white/[0.08] p-6 sm:p-7 space-y-6">
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[#EF4444]">Avatar Decoration</p>
                    <h2 className="font-display text-2xl sm:text-3xl font-bold text-white leading-tight">
                      {fireAura.name}
                    </h2>
                    <p className="text-sm text-[#B3B3BD] leading-relaxed">
                      {fireAura.description}
                    </p>
                  </div>

                  <div className="rounded-2xl bg-[#08080B] border border-white/[0.07] p-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-xs text-[#8E8E98]">Price</p>
                      <div className="mt-1 flex items-center gap-2 font-mono-tabular text-xl font-bold text-white">
                        <CoinEmblem className="w-5 h-5" />
                        <span>{fireAura.price_coins} Coins</span>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-[#8E8E98]">Your Balance</p>
                      <p className="mt-1 font-mono-tabular text-base font-bold text-white">
                        {coins} Coins
                      </p>
                    </div>
                  </div>

                  {renderPrimaryActions()}

                  <div className="pt-3 border-t border-white/[0.07] text-xs text-[#8E8E98] flex items-center justify-between gap-2">
                    <span>Synced to Profile &amp; Chats</span>
                    <span>Permanent Unlock</span>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Get More Coins Modal */}
      {coinModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Get More Coins"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-[#0E0E13] border border-white/[0.1] p-6 space-y-5 shadow-[0_24px_60px_rgba(0,0,0,0.9)]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CoinEmblem className="w-6 h-6" />
                <h3 className="font-display text-lg font-bold text-white">FLICK Coin Wallet</h3>
              </div>
              <button
                type="button"
                onClick={() => setCoinModalOpen(false)}
                aria-label="Close coin modal"
                className="min-h-[40px] min-w-[40px] rounded-full bg-[#17171D] border border-white/[0.09] flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-[#08080B] border border-white/[0.07] p-4 flex items-center justify-between">
              <span className="text-xs text-[#8E8E98]">Current Balance</span>
              <span className="font-mono-tabular text-xl font-bold text-white flex items-center gap-2">
                <CoinEmblem className="w-5 h-5" />
                {coins} Coins
              </span>
            </div>

            <div className="rounded-2xl bg-[#15080A] border border-[#DC2626]/35 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-display text-sm font-bold text-white">
                    Squad Supply Drop (+250 Coins)
                  </p>
                  <p className="text-xs text-[#B3B3BD]">
                    Free verified coin reward every 12 hours.
                  </p>
                </div>
                <span className="font-mono-tabular text-sm font-bold text-[#EF4444]">+250</span>
              </div>

              {claimRemainingMs > 0 ? (
                <div className="min-h-[44px] px-4 rounded-full bg-[#1A1A22] border border-white/[0.08] text-xs font-semibold text-[#B3B3BD] flex items-center justify-center">
                  Next claim available in {formatDurationShort(claimRemainingMs)}
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busyAction === 'claim'}
                  onClick={() => void handleClaimDailyCoins()}
                  className="w-full min-h-[46px] px-5 rounded-full bg-[#DC2626] hover:bg-[#EF4444] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer press-scale disabled:opacity-50"
                >
                  <CoinEmblem className="w-4 h-4" />
                  <span>{busyAction === 'claim' ? 'Claiming...' : 'Claim +250 Coins'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
