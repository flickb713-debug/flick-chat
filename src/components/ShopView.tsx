import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Check,
  Clock,
  Coins,
  Gift,
  History,
  Lock,
  Orbit,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  DEFAULT_AVATAR_DECORATIONS,
  DEFAULT_PROFILE_EFFECTS,
  formatCoins,
  RARITY_LABEL,
} from '../data/shopCatalog';
import {
  applyNewYearConfigToDecorations,
  applyNewYearConfigToEffects,
  formatFeaturedTimeRemaining,
  getNewYearFeaturedRemainingMs,
  isFestivalExpired,
  isNewYear2027ItemId,
  isNewYearFeaturedActive,
  NEW_YEAR_2027_DECORATIONS,
  NEW_YEAR_2027_DECORATION_IDS,
  NEW_YEAR_2027_EFFECTS,
  NEW_YEAR_2027_EFFECT_IDS,
} from '../data/newYear2027Catalog';
import {
  DAILY_LOGIN_REWARD_COINS,
  evaluateDailyLoginStatus,
} from '../lib/dailyLoginReward';
import { giftShopItem } from '../services/flickApi';
import type {
  AvatarDecoration,
  NewYearFestivalConfig,
  Profile,
  ProfileEffect,
  ShopGiftRecord,
} from '../types/flick';
import { AnimatedAvatarDecoration } from './AnimatedAvatarDecoration';
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';
import { GiftHistoryModal } from './GiftHistoryModal';
import { GiftModal } from './GiftModal';
import { ProfileEffectOverlay } from './ProfileEffectOverlay';
import {
  loadProfileEffectDurationSec,
  PROFILE_EFFECT_DURATION_OPTIONS,
  saveProfileEffectDurationSec,
  type ProfileEffectDurationSec,
} from '../lib/profileEffectPrefs';
import { useI18n } from '../lib/i18n';

export type ShopSubView =
  | 'home'
  | 'all_decorations'
  | 'nameplates'
  | 'effects'
  | 'detail';

interface NamePlateShowcaseItem {
  id: string;
  name: string;
  description: string;
  variant: 'monolith' | 'eclipse' | 'carbon';
}

interface ProfileEffectPreviewItem {
  id: string;
  name: string;
  description: string;
  variant: 'stardust' | 'aura';
}

const NAME_PLATE_ITEMS: NamePlateShowcaseItem[] = [
  {
    id: 'np_obsidian_monolith',
    name: 'Obsidian Monolith',
    description:
      'Brushed dark titanium plate accented with a precision silver crest and crisp high-contrast nameplate framing.',
    variant: 'monolith',
  },
  {
    id: 'np_lunar_eclipse',
    name: 'Lunar Eclipse Bar',
    description:
      'Minimalist midnight plate etched with an orbital crescent arc and fine silver horizon dust.',
    variant: 'eclipse',
  },
  {
    id: 'np_apex_carbon',
    name: 'Apex Carbon Strip',
    description:
      'Geometric weave nameplate finished with twin platinum edge rails built for squad rosters.',
    variant: 'carbon',
  },
];

const PROFILE_EFFECT_PREVIEWS: ProfileEffectPreviewItem[] = [
  {
    id: 'fx_celestial_stardust',
    name: 'Celestial Stardust',
    description:
      'Floating silver light particles and soft luminous orbital motes drifting across your profile showcase.',
    variant: 'stardust',
  },
  {
    id: 'fx_monochrome_aura',
    name: 'Monochrome Aura',
    description:
      'Ethereal silver energy ribbons and harmonic pulse rings engineered for black-and-white minimalism.',
    variant: 'aura',
  },
];

const BANNER_STORE_ITEMS: Array<{
  id: string;
  name: string;
  description: string;
  gradient: string;
}> = [
  {
    id: 'banner_obsidian_horizon',
    name: 'Obsidian Horizon',
    description: 'Deep matte carbon banner with subtle brushed silver horizon glow.',
    gradient: 'from-[#09090B] via-[#1C1C22] to-[#0A0A0D]',
  },
  {
    id: 'banner_chrome_pulse',
    name: 'Chrome Pulse',
    description: 'Architectural monochrome light waves tailored for high-contrast profiles.',
    gradient: 'from-[#18181B] via-[#27272A] to-[#09090B]',
  },
  {
    id: 'banner_midnight_veil',
    name: 'Midnight Veil',
    description: 'Minimalist slate-noir gradient engineered for crisp avatar contrast.',
    gradient: 'from-[#0F172A] via-[#1E293B] to-[#09090B]',
  },
];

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
  coinSyncing?: boolean;
  coinConfirmed?: boolean;
  reducedMotion: boolean;
  initialView?: ShopSubView;
  initialDecorationId?: string | null;
  initialEffectId?: string | null;
  onClose: () => void;
  onPurchase: (decorationId: string) => Promise<void>;
  onEquip: (decorationId: string | null) => Promise<void>;
  onPurchaseProfileEffect?: (effectId: string) => Promise<void>;
  onEquipProfileEffect?: (effectId: string | null) => Promise<void>;
  onGiftDecoration?: (params: {
    decorationId: string;
    recipientUserId: string;
    message?: string;
    idempotencyKey?: string;
  }) => Promise<void>;
  gifts?: ShopGiftRecord[];
  onReceiveGift?: (giftId: string) => Promise<void>;
  onOpenGiftPopup?: (gift: ShopGiftRecord) => void;
  onClaimCoins: () => Promise<{ awarded: number; coins: number; nextClaimAt: string }>;
  onOpenCoinCenter?: () => void;
  festivalConfig?: NewYearFestivalConfig | null;
  onOpenFestival?: () => void;
}

const CoinIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <span
    aria-hidden="true"
    className={`inline-flex items-center justify-center rounded-full bg-white text-[#080808] shrink-0 ${className}`}
  >
    <Coins className="w-[64%] h-[64%] stroke-[2.3]" />
  </span>
);

function getClaimCooldownRemainingMs(lastClaimAt: string | null): number {
  return evaluateDailyLoginStatus(lastClaimAt).remainingMs;
}

function formatDurationShort(ms: number): string {
  const totalMinutes = Math.ceil(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) return `${minutes}m`;
  return `${hours}h ${minutes}m`;
}

const NamePlateArtwork: React.FC<{
  item: NamePlateShowcaseItem;
  displayName: string;
  large?: boolean;
}> = ({ item, displayName, large = false }) => {
  const label = displayName?.trim() || 'Player';
  return (
    <div
      className={`relative w-full overflow-hidden rounded-2xl bg-[#1C1C1C] border border-[#303030] flex items-center justify-between px-3.5 ${
        large ? 'h-24 px-5' : 'h-[78px]'
      }`}
    >
      <svg
        viewBox="0 0 260 80"
        fill="none"
        aria-hidden="true"
        className="absolute inset-0 w-full h-full object-cover pointer-events-none opacity-85"
      >
        {item.variant === 'monolith' && (
          <>
            <path d="M0 78 L95 14 L260 14" stroke="#303030" strokeWidth="1.2" />
            <circle cx="226" cy="40" r="24" stroke="#FFFFFF" strokeOpacity="0.18" strokeWidth="1" />
            <circle cx="226" cy="40" r="14" stroke="#A0A0A0" strokeOpacity="0.28" strokeWidth="1" />
            <path d="M214 40 L238 40 M226 28 L226 52" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="1.2" />
          </>
        )}
        {item.variant === 'eclipse' && (
          <>
            <circle cx="220" cy="40" r="22" fill="#080808" stroke="#FFFFFF" strokeOpacity="0.4" strokeWidth="1.4" />
            <path d="M225 20 A 21 21 0 0 0 225 60" stroke="#FFFFFF" strokeOpacity="0.7" strokeWidth="1.5" />
            <circle cx="176" cy="24" r="1.5" fill="#FFFFFF" opacity="0.6" />
            <circle cx="192" cy="58" r="1.2" fill="#A0A0A0" opacity="0.7" />
            <circle cx="152" cy="46" r="1.3" fill="#FFFFFF" opacity="0.45" />
          </>
        )}
        {item.variant === 'carbon' && (
          <>
            <path d="M0 8 L260 8" stroke="#FFFFFF" strokeOpacity="0.25" strokeWidth="1.5" />
            <path d="M0 72 L260 72" stroke="#A0A0A0" strokeOpacity="0.2" strokeWidth="1.2" />
            <path d="M185 8 L215 72 M205 8 L235 72 M225 8 L255 72" stroke="#303030" strokeWidth="1.4" />
          </>
        )}
      </svg>

      <div className="relative z-10 min-w-0 pr-8">
        <p className={`font-display font-bold text-white truncate ${large ? 'text-lg' : 'text-xs sm:text-sm'}`}>
          {label}
        </p>
        <p className="text-[10px] text-[#A0A0A0] tracking-wide truncate">
          {item.name}
        </p>
      </div>
    </div>
  );
};

const ProfileEffectArtwork: React.FC<{
  item: ProfileEffectPreviewItem;
  animated: boolean;
  large?: boolean;
}> = ({ item, animated, large = false }) => {
  const animClass = animated ? 'fc-effect-animated' : '';

  return (
    <div
      className={`relative rounded-2xl bg-[#1C1C1C] border border-[#303030] flex items-center justify-center overflow-hidden ${
        large ? 'w-40 h-40' : 'w-20 h-20 mx-auto'
      } ${animClass}`}
    >
      <svg
        viewBox="0 0 120 120"
        fill="none"
        aria-hidden="true"
        className="w-full h-full pointer-events-none select-none"
      >
        <defs>
          <radialGradient id={`fx-core-${item.id}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.34" />
            <stop offset="55%" stopColor="#A0A0A0" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#080808" stopOpacity="0" />
          </radialGradient>
        </defs>

        <circle cx="60" cy="60" r="52" fill={`url(#fx-core-${item.id})`} className="fc-effect-pulse" />

        {item.variant === 'stardust' ? (
          <>
            <g className="fc-ring-orbit-cw" style={{ transformOrigin: '60px 60px' }}>
              <circle
                cx="60"
                cy="60"
                r="36"
                stroke="#FFFFFF"
                strokeOpacity="0.35"
                strokeWidth="1.2"
                strokeDasharray="5 9"
              />
              <circle cx="96" cy="60" r="2.8" fill="#FFFFFF" />
              <circle cx="24" cy="60" r="2" fill="#A0A0A0" />
            </g>
            <g className="fc-inferno-sparks">
              <path
                d="M60 28 L62.5 35 L70 37.5 L62.5 40 L60 47 L57.5 40 L50 37.5 L57.5 35 Z"
                fill="#FFFFFF"
                className="fc-spark-1"
              />
              <circle cx="36" cy="82" r="2.4" fill="#FFFFFF" className="fc-spark-2" />
              <circle cx="84" cy="78" r="2.1" fill="#D4D4D8" className="fc-spark-3" />
              <circle cx="60" cy="60" r="5.5" fill="#FFFFFF" fillOpacity="0.88" />
            </g>
          </>
        ) : (
          <>
            <g className="fc-ring-orbit-cw" style={{ transformOrigin: '60px 60px' }}>
              <ellipse
                cx="60"
                cy="60"
                rx="40"
                ry="18"
                transform="rotate(-28 60 60)"
                stroke="#FFFFFF"
                strokeOpacity="0.65"
                strokeWidth="1.4"
              />
            </g>
            <g className="fc-ring-orbit-ccw" style={{ transformOrigin: '60px 60px' }}>
              <ellipse
                cx="60"
                cy="60"
                rx="40"
                ry="18"
                transform="rotate(28 60 60)"
                stroke="#A0A0A0"
                strokeOpacity="0.55"
                strokeWidth="1.3"
              />
            </g>
            <circle cx="60" cy="60" r="7" fill="#FFFFFF" className="fc-effect-pulse" />
            <circle cx="88" cy="40" r="2.2" fill="#FFFFFF" className="fc-spark-1" />
            <circle cx="32" cy="80" r="2.2" fill="#D4D4D8" className="fc-spark-2" />
          </>
        )}
      </svg>
    </div>
  );
};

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
  coinSyncing = false,
  coinConfirmed = true,
  reducedMotion,
  initialView = 'home',
  initialDecorationId = null,
  initialEffectId = null,
  onClose,
  onPurchase,
  onEquip,
  onPurchaseProfileEffect,
  onEquipProfileEffect,
  onGiftDecoration,
  gifts = [],
  onReceiveGift,
  onOpenGiftPopup,
  onClaimCoins,
  onOpenCoinCenter,
  festivalConfig = null,
  onOpenFestival,
}) => {
  const decorations = useMemo(() => {
    const map = new Map(catalog.map((item) => [item.id, item]));
    const baseAndNy = [...DEFAULT_AVATAR_DECORATIONS, ...NEW_YEAR_2027_DECORATIONS];
    const seen = new Set<string>();
    const merged: AvatarDecoration[] = [];
    for (const defItem of baseAndNy) {
      if (seen.has(defItem.id)) continue;
      seen.add(defItem.id);
      merged.push(map.get(defItem.id) ?? defItem);
    }
    for (const item of catalog) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        merged.push(item);
      }
    }
    const configured = festivalConfig
      ? applyNewYearConfigToDecorations(merged, festivalConfig)
      : merged;
    return configured.sort((a, b) => (a.sort_order ?? 99) - (b.sort_order ?? 99));
  }, [catalog, festivalConfig]);

  const profileEffects = useMemo(() => {
    const map = new Map(profileEffectsCatalog.map((item) => [item.id, item]));
    const baseAndNy = [...DEFAULT_PROFILE_EFFECTS, ...NEW_YEAR_2027_EFFECTS];
    const seen = new Set<string>();
    const merged: ProfileEffect[] = [];
    for (const defItem of baseAndNy) {
      if (seen.has(defItem.id)) continue;
      seen.add(defItem.id);
      merged.push(map.get(defItem.id) ?? defItem);
    }
    for (const item of profileEffectsCatalog) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        merged.push(item);
      }
    }
    const configured = festivalConfig
      ? applyNewYearConfigToEffects(merged, festivalConfig)
      : merged;
    return configured.sort((a, b) => (a.sort_order ?? 99) - (b.sort_order ?? 99));
  }, [profileEffectsCatalog, festivalConfig]);

  const ny2027Decorations = useMemo(
    () =>
      decorations.filter((item) =>
        (NEW_YEAR_2027_DECORATION_IDS as readonly string[]).includes(item.id)
      ),
    [decorations]
  );

  const standardDecorations = useMemo(
    () =>
      decorations.filter(
        (item) => !(NEW_YEAR_2027_DECORATION_IDS as readonly string[]).includes(item.id)
      ),
    [decorations]
  );

  const ny2027Effects = useMemo(
    () =>
      profileEffects.filter((item) =>
        (NEW_YEAR_2027_EFFECT_IDS as readonly string[]).includes(item.id)
      ),
    [profileEffects]
  );

  const festivalExpired = festivalConfig ? isFestivalExpired(festivalConfig) : false;

  // Server-controlled 72-hour featured window (never restarts on Shop open)
  const [featuredClockMs, setFeaturedClockMs] = useState<number>(() => Date.now());
  const featuredNewYearActive = useMemo(
    () => isNewYearFeaturedActive(festivalConfig, new Date(featuredClockMs)),
    [festivalConfig, featuredClockMs]
  );
  const featuredRemainingMs = useMemo(
    () => getNewYearFeaturedRemainingMs(festivalConfig, new Date(featuredClockMs)),
    [festivalConfig, featuredClockMs]
  );

  useEffect(() => {
    if (!featuredNewYearActive) return;
    const timer = window.setInterval(() => {
      setFeaturedClockMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [featuredNewYearActive]);

  const renderNewYearDecorationCard = (dec: AvatarDecoration, testIdPrefix: string) => {
    const owned = isDecorationOwned(dec.id);
    const equipped = isDecorationEquipped(dec.id);
    const lockedOut = !owned && !dec.is_available;
    return (
      <div
        key={`${testIdPrefix}-${dec.id}`}
        data-testid={`${testIdPrefix}-${dec.id}`}
        className={`h-full rounded-[22px] bg-[#151518] border p-3 sm:p-4 flex flex-col items-center text-center transition-colors min-w-0 ${
          equipped
            ? 'border-amber-300/80'
            : 'border-[#2E2E35] hover:border-amber-300/50'
        }`}
      >
        <button
          type="button"
          onClick={() => handleOpenDecoration(dec)}
          className="relative w-full aspect-square rounded-[18px] bg-[#0B0B0F] border border-white/10 flex items-center justify-center p-2 cursor-pointer overflow-hidden"
          aria-label={`Preview ${dec.name}`}
        >
          <AnimatedAvatarDecoration
            avatarUrl={profile.avatar_url}
            decorationId={dec.id}
            name={profile.display_name}
            size={64}
            fitWithinPx={116}
            animated={!reducedMotion}
          />
          <span
            className={`absolute top-2 right-2 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${
              equipped
                ? 'bg-amber-300 text-black'
                : owned
                ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200'
                : 'bg-black/75 border border-white/20 text-[#D4D4D8]'
            }`}
          >
            {equipped ? 'Equipped' : owned ? 'Owned' : 'Locked'}
          </span>
        </button>

        <div className="mt-3 space-y-1 w-full min-w-0">
          <p className="font-display text-xs sm:text-sm font-bold text-white truncate">
            {dec.name}
          </p>
          <p className="text-[11px] text-[#A0A0A0] line-clamp-2 min-h-[2rem]">
            {dec.description}
          </p>
          <p className="text-xs font-mono-tabular text-amber-200 flex items-center justify-center gap-1 pt-0.5">
            <CoinIcon className="w-3.5 h-3.5 shrink-0" />
            <span>{formatCoins(dec.price_coins)} Coins</span>
          </p>
        </div>

        <div className="mt-auto pt-3 w-full">
          {owned ? (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleEquipDecoration(equipped ? null : dec.id)}
              className={`w-full min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer press-scale ${
                equipped
                  ? 'bg-[#1D1D24] border border-amber-300/60 text-amber-200'
                  : 'bg-amber-300 hover:bg-amber-200 text-black'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
              <span>{equipped ? 'Unequip' : 'Equip'}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={lockedOut}
              onClick={() => {
                handleOpenDecoration(dec);
                if (coins >= dec.price_coins && dec.is_available) {
                  setConfirmingPurchase(true);
                }
              }}
              className="w-full min-h-[40px] px-3 rounded-xl bg-white hover:bg-[#E5E5E5] text-black text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer press-scale disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Coins className="w-3.5 h-3.5" />
              <span>{lockedOut ? 'Event Ended' : 'Buy Now'}</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderProfileEffectCard = (eff: ProfileEffect, testIdPrefix: string) => {
    const owned = isEffectOwned(eff.id);
    const equipped = isEffectEquipped(eff.id);
    const lockedOut = !owned && !eff.is_available;
    return (
      <div
        key={`${testIdPrefix}-${eff.id}`}
        data-testid={`${testIdPrefix}-${eff.id}`}
        className={`h-full rounded-[22px] bg-[#151518] border p-3 sm:p-4 flex flex-col items-center text-center transition-colors min-w-0 ${
          equipped
            ? 'border-amber-300/80'
            : 'border-[#2E2E35] hover:border-amber-300/50'
        }`}
      >
        <button
          type="button"
          onClick={() => handleOpenEffect(eff)}
          aria-label={`Preview ${eff.name}`}
          className="relative w-full aspect-square rounded-[18px] bg-[#0B0B0F] border border-white/10 overflow-hidden flex items-center justify-center cursor-pointer"
        >
          <ProfileEffectOverlay
            effectId={eff.id}
            variant="compact"
            animated={!reducedMotion}
          />
          <div className="relative z-10 pointer-events-none flex flex-col items-center gap-1.5">
            <Avatar
              src={profile.avatar_url}
              name={profile.display_name}
              size="sm"
              shape="circle"
            />
          </div>
          <span
            className={`absolute top-2 right-2 z-20 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${
              equipped
                ? 'bg-amber-300 text-black'
                : owned
                ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200'
                : 'bg-black/75 border border-white/20 text-[#D4D4D8]'
            }`}
          >
            {equipped ? 'Equipped' : owned ? 'Owned' : 'Locked'}
          </span>
        </button>

        <div className="mt-3 space-y-1 w-full min-w-0">
          <p className="font-display text-xs sm:text-sm font-bold text-white truncate">
            {eff.name}
          </p>
          <p className="text-[11px] text-[#A0A0A0] line-clamp-2 min-h-[2rem]">
            {eff.description}
          </p>
          <p className="text-xs font-mono-tabular text-amber-200 flex items-center justify-center gap-1 pt-0.5">
            <CoinIcon className="w-3.5 h-3.5 shrink-0" />
            <span>{formatCoins(eff.price_coins)} Coins</span>
          </p>
        </div>

        <div className="mt-auto pt-3 w-full">
          {owned ? (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleEquipEffect(equipped ? null : eff.id)}
              className={`w-full min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer press-scale ${
                equipped
                  ? 'bg-[#1D1D24] border border-amber-300/60 text-amber-200'
                  : 'bg-amber-300 hover:bg-amber-200 text-black'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
              <span>{equipped ? 'Unequip' : 'Equip'}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={lockedOut}
              onClick={() => {
                handleOpenEffect(eff);
                if (coins >= eff.price_coins && eff.is_available) {
                  setConfirmingEffectPurchase(true);
                }
              }}
              className="w-full min-h-[40px] px-3 rounded-xl bg-white hover:bg-[#E5E5E5] text-black text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer press-scale disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Coins className="w-3.5 h-3.5" />
              <span>{lockedOut ? 'Event Ended' : 'Buy Now'}</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  const [collectionView, setCollectionView] = useState<'main' | 'all_decorations' | 'nameplates' | 'effects'>(() => {
    if (initialView === 'all_decorations') return 'all_decorations';
    if (initialView === 'nameplates') return 'nameplates';
    if (initialView === 'effects') return 'effects';
    return 'main';
  });

  const [activeDecorationModal, setActiveDecorationModal] = useState<AvatarDecoration | null>(() => {
    if (initialView === 'detail' && initialDecorationId) {
      return (
        decorations.find((d) => d.id === initialDecorationId) ??
        DEFAULT_AVATAR_DECORATIONS.find((d) => d.id === initialDecorationId) ??
        DEFAULT_AVATAR_DECORATIONS[0]
      );
    }
    return null;
  });

  const [activeEffectModal, setActiveEffectModal] = useState<ProfileEffect | null>(() => {
    if (initialEffectId) {
      return profileEffects.find((e) => e.id === initialEffectId) ?? null;
    }
    return null;
  });
  const [previewDurationSec, setPreviewDurationSec] = useState<ProfileEffectDurationSec>(() =>
    loadProfileEffectDurationSec(profile.id)
  );
  const [previewReplayKey, setPreviewReplayKey] = useState(0);

  const [comingSoonModal, setComingSoonModal] = useState<
    | { kind: 'nameplate'; item: NamePlateShowcaseItem }
    | { kind: 'effect'; item: ProfileEffectPreviewItem }
    | null
  >(null);

  const [confirmingPurchase, setConfirmingPurchase] = useState(false);
  const [confirmingEffectPurchase, setConfirmingEffectPurchase] = useState(false);
  const [giftTargetDecoration, setGiftTargetDecoration] = useState<AvatarDecoration | null>(null);
  const [giftHistoryOpen, setGiftHistoryOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<'buy' | 'equip' | 'claim' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const pendingGiftsCount = useMemo(
    () =>
      gifts.filter((g) => g.recipient_id === profile.id && g.status === 'pending').length,
    [gifts, profile.id]
  );

  useEffect(() => {
    if (initialView === 'all_decorations') setCollectionView('all_decorations');
    else if (initialView === 'nameplates') setCollectionView('nameplates');
    else if (initialView === 'effects') setCollectionView('effects');
    else if (initialView === 'home') setCollectionView('main');
    else if (initialView === 'detail') {
      setCollectionView('main');
      const target =
        decorations.find((d) => d.id === initialDecorationId) ?? decorations[0] ?? null;
      setActiveDecorationModal(target);
    }
  }, [initialView, initialDecorationId, decorations]);

  useEffect(() => {
    if (!activeDecorationModal && !activeEffectModal && !comingSoonModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && busyAction === null) {
        setActiveDecorationModal(null);
        setActiveEffectModal(null);
        setComingSoonModal(null);
        setConfirmingPurchase(false);
        setConfirmingEffectPurchase(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeDecorationModal, activeEffectModal, comingSoonModal, busyAction]);

  const claimRemainingMs = getClaimCooldownRemainingMs(lastCoinClaimAt);

  const isDecorationOwned = (id: string) => ownedDecorationIds.includes(id);

  const isDecorationEquipped = (id: string) => equippedDecorationId === id;

  const isEffectOwned = (id: string) => ownedProfileEffectIds.includes(id);

  const isEffectEquipped = (id: string) => equippedProfileEffectId === id;

  const handleOpenDecoration = (item: AvatarDecoration) => {
    setFeedback(null);
    setConfirmingPurchase(false);
    setActiveEffectModal(null);
    setActiveDecorationModal(item);
  };

  const handleOpenEffect = (item: ProfileEffect) => {
    setFeedback(null);
    setConfirmingEffectPurchase(false);
    setActiveDecorationModal(null);
    setPreviewDurationSec(loadProfileEffectDurationSec(profile.id));
    setPreviewReplayKey((k) => k + 1);
    setActiveEffectModal(item);
  };

  const handleClosePopup = () => {
    if (busyAction !== null) return;
    setActiveDecorationModal(null);
    setActiveEffectModal(null);
    setComingSoonModal(null);
    setConfirmingPurchase(false);
    setConfirmingEffectPurchase(false);
    setFeedback(null);
  };

  const handleConfirmBuy = async () => {
    if (!activeDecorationModal) return;
    setFeedback(null);
    if (isDecorationOwned(activeDecorationModal.id)) {
      setConfirmingPurchase(false);
      setFeedback({ type: 'error', text: `You already own ${activeDecorationModal.name}.` });
      return;
    }
    if (!activeDecorationModal.is_available && isNewYear2027ItemId(activeDecorationModal.id)) {
      setConfirmingPurchase(false);
      setFeedback({
        type: 'error',
        text: 'The New Year 2027 Festival offer for this decoration has ended.',
      });
      return;
    }
    if (coins < activeDecorationModal.price_coins) {
      setConfirmingPurchase(false);
      setFeedback({
        type: 'error',
        text: `Insufficient Coins. You need ${activeDecorationModal.price_coins - coins} more Coins.`,
      });
      return;
    }

    setBusyAction('buy');
    try {
      await onPurchase(activeDecorationModal.id);
      setConfirmingPurchase(false);
      setFeedback({
        type: 'success',
        text: `Congratulations! ${activeDecorationModal.name} unlocked and added to your inventory!`,
      });
    } catch (err) {
      setConfirmingPurchase(false);
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to complete purchase.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmBuyEffect = async () => {
    if (!activeEffectModal || !onPurchaseProfileEffect) return;
    setFeedback(null);
    if (isEffectOwned(activeEffectModal.id)) {
      setConfirmingEffectPurchase(false);
      setFeedback({ type: 'error', text: `You already own ${activeEffectModal.name}.` });
      return;
    }
    if (!activeEffectModal.is_available && isNewYear2027ItemId(activeEffectModal.id)) {
      setConfirmingEffectPurchase(false);
      setFeedback({
        type: 'error',
        text: 'The New Year 2027 Festival offer for this profile effect has ended.',
      });
      return;
    }
    if (coins < activeEffectModal.price_coins) {
      setConfirmingEffectPurchase(false);
      setFeedback({
        type: 'error',
        text: `Insufficient Coins. You need ${activeEffectModal.price_coins - coins} more Coins.`,
      });
      return;
    }

    setBusyAction('buy');
    try {
      await onPurchaseProfileEffect(activeEffectModal.id);
      setConfirmingEffectPurchase(false);
      setFeedback({
        type: 'success',
        text: `Congratulations! ${activeEffectModal.name} unlocked and added to your inventory!`,
      });
    } catch (err) {
      setConfirmingEffectPurchase(false);
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to complete purchase.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleEquipDecoration = async (decorationId: string | null) => {
    setFeedback(null);
    setBusyAction('equip');
    try {
      await onEquip(decorationId);
      setFeedback({
        type: 'success',
        text: decorationId
          ? 'Decoration equipped across your profile and chats.'
          : 'Decoration unequipped.',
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

  const handleEquipEffect = async (effectId: string | null) => {
    if (!onEquipProfileEffect) return;
    setFeedback(null);
    setBusyAction('equip');
    try {
      await onEquipProfileEffect(effectId);
      setFeedback({
        type: 'success',
        text: effectId
          ? 'Profile effect equipped on your profile.'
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

  const handleClaimCoins = async () => {
    setFeedback(null);
    setBusyAction('claim');
    try {
      const res = await onClaimCoins();
      setFeedback({
        type: 'success',
        text: `+${res.awarded} Coins claimed. New balance: ${res.coins} Coins.`,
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

  const renderAvatarBox = (dec: AvatarDecoration, gridMode = false) => {
    const owned = isDecorationOwned(dec.id);
    const equipped = isDecorationEquipped(dec.id);

    return (
      <motion.button
        key={dec.id}
        type="button"
        whileTap={reducedMotion ? undefined : { scale: 0.96 }}
        whileHover={reducedMotion ? undefined : { y: -2 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        onClick={() => handleOpenDecoration(dec)}
        aria-label={
          owned
            ? `${dec.name} — ${equipped ? 'Equipped' : 'Owned'}`
            : `${dec.name} — ${dec.price_coins} Coins`
        }
        className={`group flex flex-col items-center text-center cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white rounded-[24px] ${
          gridMode ? 'w-full' : 'shrink-0 w-[138px] sm:w-[164px]'
        }`}
      >
        <div
          className={`relative w-full aspect-square rounded-[24px] bg-[#151515] border transition-colors duration-200 flex items-center justify-center overflow-hidden shadow-[0_14px_34px_-18px_rgba(0,0,0,0.9)] p-2.5 ${
            equipped
              ? 'border-white/75'
              : 'border-[#303030] group-hover:border-white/55'
          }`}
        >
          <div className="relative flex items-center justify-center">
            <AnimatedAvatarDecoration
              avatarUrl={profile.avatar_url}
              decorationId={dec.id}
              name={profile.display_name}
              size={gridMode ? 68 : 60}
              fitWithinPx={gridMode ? 120 : 108}
              animated={!reducedMotion}
            />
          </div>

          {(equipped || owned) ? (
            <span className="absolute top-2 right-2 z-10 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#1C1C1C]/95 border border-[#303030] text-[9px] font-semibold text-white">
              {equipped ? (
                <>
                  <Check className="w-2.5 h-2.5" />
                  <span>Equipped</span>
                </>
              ) : (
                <span>Owned</span>
              )}
            </span>
          ) : (dec.sort_order ?? 99) <= 7 ? (
            <span className="absolute top-2 left-2 z-10 inline-flex items-center px-1.5 py-0.5 rounded-full bg-white text-black font-bold text-[9px] tracking-wider uppercase">
              NEW
            </span>
          ) : null}
        </div>

        <div className="mt-2.5 px-1 w-full space-y-0.5">
          <p className="font-display text-xs sm:text-sm font-semibold text-white truncate">
            {dec.name}
          </p>
          {owned ? (
            <div
              data-testid={`shop-owned-label-${dec.id}`}
              className="flex items-center justify-center gap-1 text-[11px] font-display font-bold uppercase tracking-[0.12em] text-white/90"
            >
              <span>OWNED</span>
            </div>
          ) : (
            <div
              data-testid={`shop-price-label-${dec.id}`}
              className="flex items-center justify-center gap-1 text-[11px] font-mono-tabular text-[#A0A0A0]"
            >
              <CoinIcon className="w-3.5 h-3.5" />
              <span>{dec.price_coins}</span>
            </div>
          )}
        </div>
      </motion.button>
    );
  };

  const { t } = useI18n();
  return (
    <div className="flex-1 h-full w-full flex flex-col bg-[#080808] light:bg-[#F5F5F7] text-white light:text-[#0A0A0A] overflow-hidden transition-colors duration-200">
      {/* 1. MAIN SHOP HEADER — Horizontally Centered FLICK CHAT SHOP Logo */}
      <div className="px-4 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 shrink-0 bg-[#080808] light:bg-[#F5F5F7]">
        <motion.header
          initial={reducedMotion ? false : { opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-4xl mx-auto rounded-[24px] bg-[#151515] light:bg-white border border-[#303030] light:border-black/10 px-3 sm:px-5 py-2.5 grid grid-cols-[1fr_auto_1fr] items-center gap-2 shadow-[0_14px_36px_-18px_rgba(0,0,0,0.75)] light:shadow-[0_8px_24px_-12px_rgba(0,0,0,0.12)]"
        >
          {/* Left slot: Clean Back Navigation */}
          <div className="flex items-center justify-start">
            <button
              type="button"
              onClick={() => {
                if (collectionView !== 'main') {
                  setCollectionView('main');
                } else {
                  onClose();
                }
              }}
              aria-label={collectionView !== 'main' ? t('common.back') : t('common.close')}
              className="min-h-[44px] min-w-[44px] rounded-full bg-[#1C1C1C] light:bg-[#F1F1F4] hover:bg-[#262626] light:hover:bg-[#E4E4EA] border border-[#303030] light:border-black/12 flex items-center justify-center text-white light:text-[#0A0A0A] cursor-pointer press-scale"
            >
              <ArrowLeft className="w-4 h-4 rtl-flip" />
            </button>
          </div>

          {/* Exact Horizontal Center: FLICK CHAT SHOP Logo & Title */}
          <div className="flex items-center justify-center gap-2.5 min-w-0">
            <BrandLogo size="sm" showWordmark={false} />
            <h1 className="font-display text-sm sm:text-base font-bold tracking-[0.12em] uppercase whitespace-nowrap">
              {t('shop.title')}
            </h1>
          </div>

          {/* Right slot: Quiet Tabular Coin Balance (opens Coin Center when wired) */}
          <div className="flex items-center justify-end">
            {(() => {
              const showPlaceholder = !coinConfirmed && coinSyncing && coins === 0;
              const coinLabel = showPlaceholder ? '—' : formatCoins(coins);
              const ariaText = showPlaceholder
                ? 'Loading coin balance'
                : coinConfirmed
                ? `${formatCoins(coins)} Coins (confirmed)`
                : `${formatCoins(coins)} Coins (cached)`;
              return onOpenCoinCenter ? (
                <button
                  type="button"
                  onClick={onOpenCoinCenter}
                  aria-label={`${t('home.openCoinCenter')} (${ariaText})`}
                  className="min-h-[36px] px-3 rounded-full bg-[#1C1C1C] light:bg-[#F1F1F4] hover:bg-[#262626] light:hover:bg-[#E4E4EA] border border-[#303030] light:border-black/12 hover:border-white/50 light:hover:border-black/35 inline-flex items-center gap-1.5 font-mono-tabular text-xs font-bold cursor-pointer press-scale transition-colors"
                >
                  <CoinIcon className="w-3.5 h-3.5" />
                  <span>{coinLabel}</span>
                  {coinSyncing && !coinConfirmed && (
                    <span
                      aria-label="Syncing coin balance"
                      className="w-1.5 h-1.5 rounded-full bg-white/70 light:bg-black/60 animate-pulse shrink-0"
                    />
                  )}
                </button>
              ) : (
                <div
                  aria-label={ariaText}
                  className="min-h-[36px] px-3 rounded-full bg-[#1C1C1C] light:bg-[#F1F1F4] border border-[#303030] light:border-black/12 inline-flex items-center gap-1.5 font-mono-tabular text-xs font-bold"
                >
                  <CoinIcon className="w-3.5 h-3.5" />
                  <span>{coinLabel}</span>
                  {coinSyncing && !coinConfirmed && (
                    <span
                      aria-label="Syncing coin balance"
                      className="w-1.5 h-1.5 rounded-full bg-white/70 light:bg-black/60 animate-pulse shrink-0"
                    />
                  )}
                </div>
              );
            })()}
          </div>
        </motion.header>
      </div>

      {/* Main Vertically Scrollable Body */}
      <div className="flex-1 smooth-scroll-y overflow-x-hidden px-4 sm:px-6 pt-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))]">
        <div className="max-w-4xl mx-auto space-y-7 min-w-0">
          <AnimatePresence initial={false}>
            {collectionView === 'main' && (
              <motion.div
                key="shop-main-view"
                initial={reducedMotion ? false : { opacity: 0.94, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.14, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-8"
              >
                {/* GIFTING & HISTORY QUICK BAR */}
                <div className="rounded-[24px] bg-[#151515] border border-[#303030] p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-[14px] bg-black border border-white/60 flex items-center justify-center text-white shrink-0">
                      <Gift className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-display text-sm font-bold text-white truncate">
                        Send &amp; Receive Gifts
                      </p>
                      <p className="text-xs text-[#A0A0A0] truncate">
                        {pendingGiftsCount > 0
                          ? `${pendingGiftsCount} pending gift${pendingGiftsCount > 1 ? 's' : ''} ready to claim`
                          : 'Gift decorations by @username with a personal note'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setGiftHistoryOpen(true)}
                      className="min-h-[40px] px-3.5 rounded-[14px] bg-[#0B0B0B] hover:bg-[#1C1C1C] border border-white/35 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer press-scale"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>Gift History</span>
                      {pendingGiftsCount > 0 && (
                        <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-white text-black font-mono-tabular text-[10px] font-bold">
                          {pendingGiftsCount}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const firstAvailable =
                          decorations.find((d) => d.is_available) ?? decorations[0] ?? null;
                        if (firstAvailable) setGiftTargetDecoration(firstAvailable);
                      }}
                      className="min-h-[40px] px-3.5 rounded-[14px] bg-white hover:bg-[#E5E5E5] text-black text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer press-scale"
                    >
                      <Gift className="w-3.5 h-3.5" />
                      <span>Send Gift</span>
                    </button>
                  </div>
                </div>

                {/* 1. HAPPY NEW YEAR FESTIVAL (Top — Server-Controlled 72-Hour Window) */}
                {featuredNewYearActive && (ny2027Decorations.length > 0 || ny2027Effects.length > 0) && (
                  <section
                    data-testid="happy-new-year-festival-section"
                    aria-label="HAPPY NEW YEAR FESTIVAL"
                    className="space-y-6"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <h2 className="font-display text-base sm:text-lg font-bold tracking-[0.06em] text-white uppercase flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
                          <span>Happy New Year Festival</span>
                        </h2>
                        <p className="text-xs text-[#A0A0A0] mt-0.5 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
                          <span>Limited 72-hour campaign • {formatFeaturedTimeRemaining(featuredRemainingMs)}</span>
                        </p>
                      </div>
                      {onOpenFestival && (
                        <button
                          type="button"
                          onClick={onOpenFestival}
                          className="min-h-[38px] px-3.5 rounded-full bg-amber-300 hover:bg-amber-200 text-black text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer press-scale shrink-0"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Festival Missions</span>
                        </button>
                      )}
                    </div>

                    {ny2027Decorations.length > 0 && (
                      <div aria-label="New Year Avatar Decorations" className="space-y-3">
                        <h3 className="font-display text-xs sm:text-sm font-bold uppercase tracking-[0.08em] text-amber-200">
                          New Year Avatar Decorations
                        </h3>
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 items-stretch">
                          {ny2027Decorations.map((dec) =>
                            renderNewYearDecorationCard(dec, 'featured-ny-dec')
                          )}
                        </div>
                      </div>
                    )}

                    {ny2027Effects.length > 0 && (
                      <div aria-label="New Year Profile Effects" className="space-y-3">
                        <h3 className="font-display text-xs sm:text-sm font-bold uppercase tracking-[0.08em] text-amber-200">
                          New Year Profile Effects
                        </h3>
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 items-stretch">
                          {ny2027Effects.map((eff) =>
                            renderProfileEffectCard(eff, 'featured-ny-fx')
                          )}
                        </div>
                      </div>
                    )}
                  </section>
                )}

                {festivalExpired && (
                  <div className="rounded-2xl bg-[#141418] border border-amber-400/25 px-4 py-3 text-xs text-amber-100/90 flex items-center gap-2.5">
                    <Lock className="w-4 h-4 text-amber-300 shrink-0" />
                    <span>
                      Festival ended — previously unlocked items remain in your inventory and can still be equipped anytime.
                    </span>
                  </div>
                )}

                {/* FIRST MAIN CATEGORY: AVATAR DECORATION (Existing Avatar Decorations + Banner Store) */}
                <section aria-label="Avatar Decoration" className="space-y-6">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-display text-base sm:text-lg font-bold text-white uppercase tracking-[0.06em] flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-white shrink-0" aria-hidden="true" />
                        <span>Avatar Decoration</span>
                      </h2>
                      <p className="text-xs text-[#A0A0A0] mt-0.5">
                        {decorations.filter((d) => isDecorationOwned(d.id)).length}/{decorations.length} Owned • Avatar frames & Banner Store
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCollectionView('all_decorations')}
                      className="min-h-[38px] px-3.5 rounded-full bg-[#151515] hover:bg-[#1C1C1C] border border-[#303030] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer press-scale whitespace-nowrap shrink-0"
                    >
                      <span>See All</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Existing Avatar Decoration Products */}
                  <div aria-label="Existing Avatar Decoration Products" className="space-y-4">
                    <div className="flex flex-nowrap gap-3 sm:gap-4 overflow-x-auto smooth-scroll-x pb-1">
                      {standardDecorations.map((dec) => renderAvatarBox(dec, false))}
                    </div>
                    {ny2027Decorations.length > 0 && (
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 items-stretch">
                        {ny2027Decorations.map((dec) =>
                          renderNewYearDecorationCard(dec, 'ny2027-dec-card')
                        )}
                      </div>
                    )}
                  </div>

                  {/* Banner Store Products (Inside Avatar Decoration) */}
                  <div aria-label="BANNER STORE" className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="font-display text-xs sm:text-sm font-bold uppercase tracking-[0.08em] text-[#E4E4E7]">
                        Banner Store
                      </h3>
                      <span className="text-[11px] font-medium text-[#A0A0A0]">Coming Soon</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-stretch">
                      {BANNER_STORE_ITEMS.map((banner) => (
                        <div
                          key={banner.id}
                          className="h-full rounded-[22px] bg-[#151518] border border-[#2E2E35] p-3.5 flex flex-col gap-3 min-w-0"
                        >
                          <div
                            className={`w-full h-[78px] rounded-2xl bg-gradient-to-r ${banner.gradient} border border-white/10`}
                          />
                          <div className="flex items-start justify-between gap-2 px-0.5 mt-auto">
                            <div className="min-w-0">
                              <p className="font-display text-xs sm:text-sm font-semibold text-white truncate">
                                {banner.name}
                              </p>
                              <p className="text-[11px] text-[#A0A0A0] line-clamp-2 mt-0.5">
                                {banner.description}
                              </p>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>

                {/* SECOND MAIN CATEGORY: NAMEPLATES (Directly Below Avatar Decoration) */}
                <section aria-label="NAMEPLATES" className="space-y-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-display text-base sm:text-lg font-bold tracking-[0.06em] text-white uppercase flex items-center gap-2">
                        <BadgeCheck className="w-4 h-4 text-white shrink-0" aria-hidden="true" />
                        <span>Nameplates</span>
                      </h2>
                      <p className="text-xs text-[#A0A0A0] mt-0.5">
                        Custom profile & squad roster nameplates
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCollectionView('nameplates')}
                      className="min-h-[38px] px-3.5 rounded-full bg-[#151515] hover:bg-[#1C1C1C] border border-[#303030] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer press-scale whitespace-nowrap shrink-0"
                    >
                      <span>See All</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-stretch">
                    {NAME_PLATE_ITEMS.map((item) => (
                      <motion.button
                        key={item.id}
                        type="button"
                        whileTap={reducedMotion ? undefined : { scale: 0.97 }}
                        onClick={() => setComingSoonModal({ kind: 'nameplate', item })}
                        className="h-full rounded-[22px] bg-[#151518] border border-[#2E2E35] hover:border-white/45 p-3.5 text-left transition-colors cursor-pointer flex flex-col gap-3 min-w-0"
                      >
                        <NamePlateArtwork item={item} displayName={profile.display_name} />
                        <div className="flex items-center justify-between gap-2 px-0.5 mt-auto">
                          <p className="font-display text-xs sm:text-sm font-semibold text-white truncate">
                            {item.name}
                          </p>
                          <span className="text-[11px] font-medium text-[#A0A0A0] whitespace-nowrap shrink-0">
                            Coming Soon
                          </span>
                        </div>
                      </motion.button>
                    ))}
                  </div>
                </section>

                {/* THIRD MAIN CATEGORY: PROFILE EFFECTS (Directly Below Nameplates) */}
                <section aria-label="PROFILE EFFECTS" className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <h2 className="font-display text-base sm:text-lg font-bold tracking-[0.06em] text-white uppercase flex items-center gap-2">
                        <Orbit className="w-4 h-4 text-white shrink-0" aria-hidden="true" />
                        <span>Profile Effects</span>
                      </h2>
                      <p className="text-xs text-[#A0A0A0] mt-0.5">
                        {ny2027Effects.filter((e) => isEffectOwned(e.id)).length}/{ny2027Effects.length} Owned • Full-profile cinematic animations
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCollectionView('effects')}
                      className="min-h-[38px] px-3.5 rounded-full bg-[#151515] hover:bg-[#1C1C1C] border border-[#303030] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer press-scale whitespace-nowrap shrink-0"
                    >
                      <span>See All</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 items-stretch">
                    {ny2027Effects.map((eff) =>
                      renderProfileEffectCard(eff, 'ny2027-fx-card')
                    )}
                    {PROFILE_EFFECT_PREVIEWS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setComingSoonModal({ kind: 'effect', item })}
                        className="h-full rounded-[22px] bg-[#151518] border border-[#2E2E35] hover:border-white/45 p-3 sm:p-4 flex flex-col items-center text-center transition-colors cursor-pointer min-w-0"
                      >
                        <div className="relative w-full aspect-square rounded-[18px] bg-[#0B0B0F] border border-white/10 flex items-center justify-center overflow-hidden">
                          <ProfileEffectArtwork item={item} animated={!reducedMotion} />
                          <span className="absolute top-2 right-2 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-black/75 border border-white/20 text-[#D4D4D8]">
                            Soon
                          </span>
                        </div>
                        <div className="mt-3 space-y-1 w-full min-w-0">
                          <p className="font-display text-xs sm:text-sm font-bold text-white truncate">
                            {item.name}
                          </p>
                          <p className="text-[11px] text-[#A0A0A0] line-clamp-2 min-h-[2rem]">
                            {item.description}
                          </p>
                        </div>
                        <div className="mt-auto pt-3 w-full">
                          <span className="w-full min-h-[40px] px-3 rounded-xl bg-[#1D1D24] border border-white/15 text-xs font-semibold text-[#D4D4D8] inline-flex items-center justify-center">
                            Coming Soon
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              </motion.div>
            )}

            {/* DEDICATED AVATAR DECORATIONS COLLECTION SCREEN */}
            {collectionView === 'all_decorations' && (
              <motion.section
                key="shop-all-decorations"
                aria-label="All Avatar Decorations"
                initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -8 }}
                transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                      <Sparkles className="w-5 h-5 text-white shrink-0" aria-hidden="true" />
                      <span>Avatar Decorations</span>
                    </h2>
                    <p className="text-xs text-[#A0A0A0] mt-0.5">
                      Tap any cosmetic to preview and unlock with Coins
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCollectionView('main')}
                    className="min-h-[40px] px-4 rounded-full bg-[#151515] hover:bg-[#1C1C1C] border border-[#303030] text-xs font-semibold text-white cursor-pointer press-scale"
                  >
                    Back
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  {decorations.map((dec) => renderAvatarBox(dec, true))}
                </div>
              </motion.section>
            )}

            {/* DEDICATED NAME PLATE COLLECTION SCREEN (COMING SOON) */}
            {collectionView === 'nameplates' && (
              <motion.section
                key="shop-all-nameplates"
                aria-label="All Name Plates"
                initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -8 }}
                transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                      <BadgeCheck className="w-5 h-5 text-white shrink-0" aria-hidden="true" />
                      <span>Name Plates</span>
                    </h2>
                    <p className="text-xs text-[#A0A0A0] mt-0.5">
                      Coming Soon — Purchases are currently disabled
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCollectionView('main')}
                    className="min-h-[40px] px-4 rounded-full bg-[#151515] hover:bg-[#1C1C1C] border border-[#303030] text-xs font-semibold text-white cursor-pointer press-scale"
                  >
                    Back
                  </button>
                </div>

                <div className="rounded-[24px] bg-[#151515] border border-[#303030] p-4 flex items-center gap-3 text-xs text-[#A0A0A0]">
                  <Clock className="w-4 h-4 text-white shrink-0" />
                  <span>Name Plates are launching soon in FLICK CHAT SHOP. Previews below are locked.</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {NAME_PLATE_ITEMS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setComingSoonModal({ kind: 'nameplate', item })}
                      className="rounded-[24px] bg-[#151515] border border-[#303030] hover:border-white/45 p-4 text-left transition-colors cursor-pointer space-y-3"
                    >
                      <NamePlateArtwork item={item} displayName={profile.display_name} />
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-display text-sm font-bold text-white truncate">
                          {item.name}
                        </p>
                        <span className="text-[11px] font-semibold text-[#A0A0A0]">Coming Soon</span>
                      </div>
                      <p className="text-xs text-[#A0A0A0] line-clamp-2">{item.description}</p>
                    </button>
                  ))}
                </div>
              </motion.section>
            )}

            {/* DEDICATED PROFILE DECORATION COLLECTION SCREEN (COMING SOON) */}
            {collectionView === 'effects' && (
              <motion.section
                key="shop-all-effects"
                aria-label="All Profile Decorations"
                initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -8 }}
                transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                      <Orbit className="w-5 h-5 text-white shrink-0" aria-hidden="true" />
                      <span>Profile Decoration</span>
                    </h2>
                    <p className="text-xs text-[#A0A0A0] mt-0.5">
                      Coming Soon — Purchases are currently disabled
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCollectionView('main')}
                    className="min-h-[40px] px-4 rounded-full bg-[#151515] hover:bg-[#1C1C1C] border border-[#303030] text-xs font-semibold text-white cursor-pointer press-scale"
                  >
                    Back
                  </button>
                </div>

                {ny2027Effects.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-xs font-bold uppercase tracking-[0.14em] text-amber-300">
                        NEW YEAR 2027 — PROFILE EFFECTS
                      </h3>
                      <span className="text-[11px] font-mono-tabular text-[#A0A0A0]">
                        {ny2027Effects.filter((e) => isEffectOwned(e.id)).length}/{ny2027Effects.length} Owned
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {ny2027Effects.map((eff) => {
                        const owned = isEffectOwned(eff.id);
                        const equipped = isEffectEquipped(eff.id);
                        return (
                          <button
                            key={eff.id}
                            type="button"
                            onClick={() => handleOpenEffect(eff)}
                            className="rounded-[24px] bg-[#151515] border border-amber-400/35 hover:border-amber-300 p-5 flex flex-col items-center text-center transition-colors cursor-pointer space-y-3"
                          >
                            <div className="relative w-24 h-24 rounded-2xl bg-[#0B0B0F] border border-white/10 overflow-hidden flex items-center justify-center">
                              <ProfileEffectOverlay
                                effectId={eff.id}
                                variant="compact"
                                animated={!reducedMotion}
                              />
                              <Avatar
                                src={profile.avatar_url}
                                name={profile.display_name}
                                size="sm"
                                shape="circle"
                              />
                            </div>
                            <div className="space-y-1">
                              <p className="font-display text-sm font-bold text-white">{eff.name}</p>
                              <p className="text-xs text-[#A0A0A0]">{eff.description}</p>
                              <p className="text-[11px] font-semibold text-amber-200 pt-1">
                                {equipped
                                  ? 'Equipped'
                                  : owned
                                  ? 'Owned — Tap to Equip'
                                  : `${formatCoins(eff.price_coins)} Coins`}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="rounded-[24px] bg-[#151515] border border-[#303030] p-4 flex items-center gap-3 text-xs text-[#A0A0A0]">
                  <Sparkles className="w-4 h-4 text-white shrink-0" />
                  <span>Additional Profile Decoration effects are coming soon. No coins can be spent on previews below yet.</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {PROFILE_EFFECT_PREVIEWS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setComingSoonModal({ kind: 'effect', item })}
                      className="rounded-[24px] bg-[#151515] border border-[#303030] hover:border-white/45 p-5 flex flex-col items-center text-center transition-colors cursor-pointer space-y-3"
                    >
                      <ProfileEffectArtwork item={item} animated={!reducedMotion} />
                      <div className="space-y-1">
                        <p className="font-display text-sm font-bold text-white">{item.name}</p>
                        <p className="text-xs text-[#A0A0A0]">{item.description}</p>
                        <p className="text-[11px] font-semibold text-white/80 pt-1">Coming Soon</p>
                      </div>
                    </button>
                  ))}
                </div>
              </motion.section>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* 5. ITEM CLICK INTERACTION — AVATAR DECORATION DETAIL POPUP */}
      <AnimatePresence>
        {activeDecorationModal && (
          <motion.div
            key="cosmetic-detail-backdrop"
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.18 }}
            onClick={handleClosePopup}
            className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={`FLICK CHAT SHOP — ${activeDecorationModal.name}`}
              initial={reducedMotion ? false : { opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, scale: 0.95, y: 8 }}
              transition={{ duration: reducedMotion ? 0 : 0.22, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-[28px] bg-[#080808] border border-[#303030] p-6 sm:p-8 shadow-[0_28px_80px_rgba(0,0,0,0.95)] flex flex-col items-center text-center space-y-5"
            >
              {/* Centered FLICK CHAT SHOP Title */}
              <div className="w-full flex flex-col items-center justify-center gap-2">
                <BrandLogo size="sm" showWordmark={false} />
                <p className="font-display text-sm sm:text-base font-bold tracking-[0.16em] text-white uppercase text-center">
                  FLICK CHAT SHOP
                </p>
              </div>

              {/* Large Item Preview */}
              <div className="w-44 h-44 sm:w-48 sm:h-48 rounded-[26px] bg-[#151515] border border-[#303030] flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] p-3">
                <AnimatedAvatarDecoration
                  avatarUrl={profile.avatar_url}
                  decorationId={activeDecorationModal.id}
                  name={profile.display_name}
                  size={100}
                  fitWithinPx={154}
                  animated={!reducedMotion}
                />
              </div>

              {/* Item Name, Rarity & Description */}
              <div className="space-y-2 max-w-xs">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
                  {activeDecorationModal.name}
                </h2>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A0A0A0]">
                  {RARITY_LABEL[activeDecorationModal.rarity]}
                </p>
                <p className="text-xs sm:text-sm text-[#A0A0A0] leading-relaxed">
                  {activeDecorationModal.description}
                </p>
              </div>

              {/* Feedback Message */}
              {feedback && (
                <div
                  role="status"
                  className="w-full rounded-2xl bg-[#151515] border border-[#303030] px-4 py-3 text-xs text-white flex items-center justify-between gap-2 text-left"
                >
                  <span>{feedback.text}</span>
                  <button
                    type="button"
                    onClick={() => setFeedback(null)}
                    aria-label="Dismiss message"
                    className="p-1 rounded-full text-[#A0A0A0] hover:text-white cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Action Controls: Owned/Equipped OR Purchase Confirmation OR Insufficient Coins OR Buy Now */}
              <div className="w-full space-y-3 pt-1">
                {(() => {
                  const owned = isDecorationOwned(activeDecorationModal.id);
                  const equipped = isDecorationEquipped(activeDecorationModal.id);

                  if (owned) {
                    if (equipped) {
                      return (
                        <>
                          <div className="w-full min-h-[46px] px-5 rounded-full bg-[#1C1C1C] border border-white/40 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2">
                            <Check className="w-4 h-4" />
                            <span>Currently Equipped</span>
                          </div>
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void handleEquipDecoration(null)}
                            className="w-full min-h-[46px] px-6 rounded-full bg-[#151515] hover:bg-[#1C1C1C] border border-[#303030] text-xs sm:text-sm font-semibold text-white cursor-pointer press-scale disabled:opacity-50"
                          >
                            {busyAction === 'equip' ? 'Updating...' : 'Unequip Decoration'}
                          </button>
                        </>
                      );
                    }

                    return (
                      <>
                        <div className="w-full min-h-[40px] px-5 rounded-full bg-[#1C1C1C] border border-[#303030] text-white/90 text-xs font-display font-bold uppercase tracking-[0.14em] inline-flex items-center justify-center gap-1.5">
                          <Check className="w-3.5 h-3.5" />
                          <span>OWNED</span>
                        </div>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleEquipDecoration(activeDecorationModal.id)}
                          className="w-full min-h-[50px] px-6 rounded-full bg-white hover:bg-[#E5E5E5] text-[#080808] font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer press-scale disabled:opacity-50"
                        >
                          <Sparkles className="w-4 h-4" />
                          <span>
                            {busyAction === 'equip' ? 'Equipping...' : 'Equip Decoration'}
                          </span>
                        </button>
                      </>
                    );
                  }

                  if (coins < activeDecorationModal.price_coins) {
                    return (
                      <div className="space-y-3 w-full">
                        <div className="p-4 rounded-2xl bg-[#151515] border border-[#303030] text-left flex items-start gap-3">
                          <Lock className="w-4 h-4 text-white shrink-0 mt-0.5" />
                          <div className="space-y-1 text-xs">
                            <p className="font-bold text-white">Insufficient Coins</p>
                            <p className="text-[#A0A0A0]">
                              You need{' '}
                              <span className="font-mono-tabular font-bold text-white">
                                {activeDecorationModal.price_coins - coins}
                              </span>{' '}
                              more Coins (Price: {activeDecorationModal.price_coins} Coins · Your
                              Balance: {coins} Coins).
                            </p>
                          </div>
                        </div>

                        {claimRemainingMs === 0 ? (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void handleClaimCoins()}
                            className="w-full min-h-[48px] px-6 rounded-full bg-white hover:bg-[#E5E5E5] text-[#080808] font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer press-scale disabled:opacity-50"
                          >
                            <Coins className="w-4 h-4" />
                            <span>
                              {busyAction === 'claim'
                                ? 'Claiming Coins...'
                                : `Claim +${DAILY_LOGIN_REWARD_COINS} Daily Coins`}
                            </span>
                          </button>
                        ) : (
                          <p className="text-xs text-[#A0A0A0]">
                            Daily login reward resets in {formatDurationShort(claimRemainingMs)} (00:00 UTC)
                          </p>
                        )}
                      </div>
                    );
                  }

                  if (confirmingPurchase) {
                    return (
                      <div className="space-y-3 w-full rounded-2xl bg-[#151515] border border-[#303030] p-4 text-left">
                        <p className="text-xs font-bold uppercase tracking-wider text-white">
                          Confirm Purchase
                        </p>
                        <div className="text-xs text-[#D4D4D8] space-y-1 font-mono-tabular">
                          <p>
                            Item:{' '}
                            <span className="font-semibold text-white">
                              {activeDecorationModal.name}
                            </span>
                          </p>
                          <p>
                            Price:{' '}
                            <span className="font-bold text-amber-200">
                              {activeDecorationModal.price_coins} Coins
                            </span>
                          </p>
                          <p>
                            Current Balance:{' '}
                            <span className="text-white">
                              {coins >= 999_000_000 ? '∞' : coins} Coins
                            </span>
                          </p>
                          <p>
                            Remaining Balance:{' '}
                            <span className="text-emerald-300 font-bold">
                              {coins >= 999_000_000
                                ? '∞'
                                : coins - activeDecorationModal.price_coins}{' '}
                              Coins
                            </span>
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleConfirmBuy()}
                          className="w-full min-h-[48px] px-6 rounded-full bg-white hover:bg-[#E5E5E5] text-[#080808] font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer press-scale disabled:opacity-50"
                        >
                          <Coins className="w-4 h-4" />
                          <span>
                            {busyAction === 'buy'
                              ? 'Completing Purchase...'
                              : `Confirm Purchase — ${activeDecorationModal.price_coins} Coins`}
                          </span>
                        </button>
                      </div>
                    );
                  }

                  return (
                    <div className="flex items-center gap-2.5 w-full">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => setConfirmingPurchase(true)}
                        className="flex-1 min-h-[52px] px-5 rounded-full bg-white hover:bg-[#E5E5E5] text-[#080808] font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer press-scale shadow-[0_12px_30px_-12px_rgba(255,255,255,0.45)] disabled:opacity-50"
                      >
                        <Coins className="w-4 h-4 stroke-[2.3]" />
                        <span>BUY NOW — {activeDecorationModal.price_coins} Coins</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => setGiftTargetDecoration(activeDecorationModal)}
                        aria-label={`Gift ${activeDecorationModal.name}`}
                        className="min-h-[52px] px-5 rounded-full bg-[#111111] hover:bg-white hover:text-black border-[1.5px] border-white/80 text-white font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer press-scale shrink-0 transition-colors disabled:opacity-50"
                      >
                        <Gift className="w-4 h-4" />
                        <span>Gift</span>
                      </button>
                    </div>
                  );
                })()}

                {isDecorationOwned(activeDecorationModal.id) && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setGiftTargetDecoration(activeDecorationModal)}
                    className="w-full min-h-[46px] px-6 rounded-full bg-[#111111] hover:bg-white hover:text-black border-[1.5px] border-white/75 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer press-scale transition-colors"
                  >
                    <Gift className="w-4 h-4" />
                    <span>Gift to a Friend</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleClosePopup}
                  className="w-full min-h-[44px] px-6 rounded-full bg-transparent hover:bg-[#1C1C1C] text-sm font-semibold text-[#A0A0A0] hover:text-white transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* PROFILE EFFECT DETAIL & CONFIRMATION MODAL */}
      <AnimatePresence>
        {activeEffectModal && (
          <motion.div
            key="effect-detail-backdrop"
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.18 }}
            onClick={handleClosePopup}
            className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={`FLICK CHAT SHOP — ${activeEffectModal.name}`}
              initial={reducedMotion ? false : { opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, scale: 0.95, y: 8 }}
              transition={{ duration: reducedMotion ? 0 : 0.22, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-[28px] bg-[#080808] border border-amber-400/35 p-6 sm:p-8 shadow-[0_28px_80px_rgba(0,0,0,0.95)] flex flex-col items-center text-center space-y-5"
            >
              <div className="w-full flex flex-col items-center justify-center gap-2">
                <BrandLogo size="sm" showWordmark={false} />
                <p className="font-display text-sm sm:text-base font-bold tracking-[0.16em] text-amber-200 uppercase text-center">
                  NEW YEAR 2027 · PROFILE EFFECT
                </p>
              </div>

              {/* Live Full-Profile Effect Stage Preview */}
              <div className="relative w-full h-64 sm:h-72 rounded-[24px] bg-[#0B0B10] border border-[#303038] overflow-hidden flex flex-col items-center justify-center">
                <ProfileEffectOverlay
                  effectId={activeEffectModal.id}
                  animated={!reducedMotion}
                  active={Boolean(activeEffectModal)}
                  playOnce={true}
                  durationSec={previewDurationSec}
                  replayKey={`${activeEffectModal.id}-${previewDurationSec}-${previewReplayKey}`}
                  className="z-[5]"
                />
                <div className="relative z-10 pointer-events-none flex flex-col items-center gap-2.5">
                  <Avatar
                    src={profile.avatar_url}
                    name={profile.display_name}
                    size="xl"
                    shape="circle"
                    decorationId={equippedDecorationId}
                  />
                  <span className="font-display text-sm font-bold text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)]">
                    {profile.display_name}
                  </span>
                </div>
              </div>

              {/* Preview Duration & Replay Controls */}
              <div className="flex items-center justify-center gap-2 w-full">
                <div
                  role="radiogroup"
                  aria-label="Preview effect duration"
                  className="inline-flex items-center p-1 rounded-xl bg-[#141418] border border-[#2C2C34]"
                >
                  {PROFILE_EFFECT_DURATION_OPTIONS.map((sec) => {
                    const isSelected = previewDurationSec === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => {
                          const saved = saveProfileEffectDurationSec(sec, profile.id);
                          setPreviewDurationSec(saved);
                          setPreviewReplayKey((k) => k + 1);
                        }}
                        className={`min-h-[30px] px-3 rounded-lg text-xs font-mono-tabular font-semibold transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-white text-black'
                            : 'text-[#A0A0A0] hover:text-white'
                        }`}
                      >
                        {sec}s
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewReplayKey((k) => k + 1)}
                  aria-label="Replay effect preview"
                  className="min-h-[38px] px-3 rounded-xl bg-[#141418] hover:bg-[#1F1F26] border border-[#2C2C34] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Replay</span>
                </button>
              </div>

              <div className="space-y-2 max-w-xs">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
                  {activeEffectModal.name}
                </h2>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-300">
                  {RARITY_LABEL[activeEffectModal.rarity] ?? activeEffectModal.rarity} ·{' '}
                  {formatCoins(activeEffectModal.price_coins)} Coins
                </p>
                <p className="text-xs sm:text-sm text-[#A0A0A0] leading-relaxed">
                  {activeEffectModal.description}
                </p>
              </div>

              {feedback && (
                <div
                  role="status"
                  className="w-full rounded-2xl bg-[#151515] border border-amber-300/40 px-4 py-3 text-xs text-white flex items-center justify-between gap-2 text-left"
                >
                  <span>{feedback.text}</span>
                  <button
                    type="button"
                    onClick={() => setFeedback(null)}
                    aria-label="Dismiss message"
                    className="p-1 rounded-full text-[#A0A0A0] hover:text-white cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="w-full space-y-3 pt-1">
                {(() => {
                  const owned = isEffectOwned(activeEffectModal.id);
                  const equipped = isEffectEquipped(activeEffectModal.id);

                  if (owned) {
                    if (equipped) {
                      return (
                        <>
                          <div className="w-full min-h-[44px] px-5 rounded-full bg-[#1C1C1C] border border-amber-300/50 text-amber-200 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2">
                            <Check className="w-4 h-4" />
                            <span>Currently Equipped</span>
                          </div>
                          <button
                            type="button"
                            disabled={busyAction !== null || !onEquipProfileEffect}
                            onClick={() => void handleEquipEffect(null)}
                            className="w-full min-h-[46px] px-6 rounded-full bg-[#151515] hover:bg-[#1C1C1C] border border-[#303030] text-xs sm:text-sm font-semibold text-white cursor-pointer press-scale disabled:opacity-50"
                          >
                            {busyAction === 'equip' ? 'Updating...' : 'Unequip Effect'}
                          </button>
                        </>
                      );
                    }

                    return (
                      <>
                        <div className="w-full min-h-[40px] px-5 rounded-full bg-[#1C1C1C] border border-[#303030] text-white/90 text-xs font-display font-bold uppercase tracking-[0.14em] inline-flex items-center justify-center gap-1.5">
                          <Check className="w-3.5 h-3.5" />
                          <span>OWNED</span>
                        </div>
                        <button
                          type="button"
                          disabled={busyAction !== null || !onEquipProfileEffect}
                          onClick={() => void handleEquipEffect(activeEffectModal.id)}
                          className="w-full min-h-[50px] px-6 rounded-full bg-amber-300 hover:bg-amber-200 text-black font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer press-scale disabled:opacity-50"
                        >
                          <Sparkles className="w-4 h-4" />
                          <span>{busyAction === 'equip' ? 'Equipping...' : 'Equip Effect'}</span>
                        </button>
                      </>
                    );
                  }

                  if (!activeEffectModal.is_available && isNewYear2027ItemId(activeEffectModal.id)) {
                    return (
                      <div className="p-4 rounded-2xl bg-[#151515] border border-[#303030] text-xs text-[#A0A0A0]">
                        The New Year 2027 event window for purchasing this profile effect has ended.
                      </div>
                    );
                  }

                  if (coins < activeEffectModal.price_coins) {
                    return (
                      <div className="p-4 rounded-2xl bg-[#151515] border border-[#303030] text-left flex items-start gap-3">
                        <Lock className="w-4 h-4 text-white shrink-0 mt-0.5" />
                        <div className="space-y-1 text-xs">
                          <p className="font-bold text-white">Insufficient Coins</p>
                          <p className="text-[#A0A0A0]">
                            You need{' '}
                            <span className="font-mono-tabular font-bold text-white">
                              {activeEffectModal.price_coins - coins}
                            </span>{' '}
                            more Coins (Price: {activeEffectModal.price_coins} Coins · Your Balance:{' '}
                            {coins} Coins).
                          </p>
                        </div>
                      </div>
                    );
                  }

                  if (confirmingEffectPurchase) {
                    return (
                      <div className="space-y-3 w-full rounded-2xl bg-[#151515] border border-amber-300/35 p-4 text-left">
                        <p className="text-xs font-bold uppercase tracking-wider text-amber-200">
                          Confirm Purchase
                        </p>
                        <div className="text-xs text-[#D4D4D8] space-y-1 font-mono-tabular">
                          <p>Item: <span className="text-white font-semibold">{activeEffectModal.name}</span></p>
                          <p>Price: <span className="text-amber-200 font-bold">{activeEffectModal.price_coins} Coins</span></p>
                          <p>Current Balance: <span className="text-white">{coins >= 999_000_000 ? '∞' : coins} Coins</span></p>
                          <p>
                            Remaining Balance:{' '}
                            <span className="text-emerald-300 font-bold">
                              {coins >= 999_000_000 ? '∞' : coins - activeEffectModal.price_coins} Coins
                            </span>
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleConfirmBuyEffect()}
                          className="w-full min-h-[48px] px-6 rounded-full bg-amber-300 hover:bg-amber-200 text-black font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer press-scale disabled:opacity-50"
                        >
                          <Coins className="w-4 h-4" />
                          <span>
                            {busyAction === 'buy'
                              ? 'Completing Purchase...'
                              : `Confirm Purchase — ${activeEffectModal.price_coins} Coins`}
                          </span>
                        </button>
                      </div>
                    );
                  }

                  return (
                    <button
                      type="button"
                      disabled={busyAction !== null || !onPurchaseProfileEffect}
                      onClick={() => setConfirmingEffectPurchase(true)}
                      className="w-full min-h-[52px] px-5 rounded-full bg-white hover:bg-[#E5E5E5] text-[#080808] font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer press-scale disabled:opacity-50"
                    >
                      <Coins className="w-4 h-4 stroke-[2.3]" />
                      <span>BUY NOW — {activeEffectModal.price_coins} Coins</span>
                    </button>
                  );
                })()}

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleClosePopup}
                  className="w-full min-h-[44px] px-6 rounded-full bg-transparent hover:bg-[#1C1C1C] text-sm font-semibold text-[#A0A0A0] hover:text-white transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* COMING SOON POPUP FOR NAME PLATES & PROFILE DECORATIONS */}
      <AnimatePresence>
        {comingSoonModal && (
          <motion.div
            key="coming-soon-backdrop"
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.18 }}
            onClick={handleClosePopup}
            className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={`FLICK CHAT SHOP — ${comingSoonModal.item.name} Coming Soon`}
              initial={reducedMotion ? false : { opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, scale: 0.95, y: 8 }}
              transition={{ duration: reducedMotion ? 0 : 0.22, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-[28px] bg-[#080808] border border-[#303030] p-6 sm:p-8 shadow-[0_28px_80px_rgba(0,0,0,0.95)] flex flex-col items-center text-center space-y-5"
            >
              <div className="w-full flex flex-col items-center justify-center gap-2">
                <BrandLogo size="sm" showWordmark={false} />
                <p className="font-display text-sm sm:text-base font-bold tracking-[0.16em] text-white uppercase text-center">
                  FLICK CHAT SHOP
                </p>
              </div>

              <div className="w-full rounded-[24px] bg-[#151515] border border-[#303030] p-6 flex items-center justify-center">
                {comingSoonModal.kind === 'nameplate' ? (
                  <NamePlateArtwork
                    item={comingSoonModal.item}
                    displayName={profile.display_name}
                    large
                  />
                ) : (
                  <ProfileEffectArtwork
                    item={comingSoonModal.item}
                    animated={!reducedMotion}
                    large
                  />
                )}
              </div>

              <div className="space-y-2 max-w-xs">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
                  {comingSoonModal.item.name}
                </h2>
                <p className="text-xs sm:text-sm text-[#A0A0A0] leading-relaxed">
                  {comingSoonModal.item.description}
                </p>
              </div>

              <div className="w-full rounded-2xl bg-[#151515] border border-[#303030] p-4 flex items-center justify-center gap-2.5 text-sm font-semibold text-white">
                <Clock className="w-4 h-4 text-[#A0A0A0]" />
                <span>Coming Soon — Purchases Disabled</span>
              </div>

              <button
                type="button"
                onClick={handleClosePopup}
                className="w-full min-h-[44px] px-6 rounded-full bg-[#1C1C1C] hover:bg-[#262626] border border-[#303030] text-sm font-semibold text-white transition-colors cursor-pointer press-scale"
              >
                Cancel
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <GiftModal
        open={Boolean(giftTargetDecoration)}
        mode="coins"
        currentUserId={profile.id}
        itemId={giftTargetDecoration?.id}
        itemName={giftTargetDecoration?.name || ''}
        catalogItems={decorations.filter((d) => d.is_available)}
        onSelectItem={(item) => setGiftTargetDecoration(item)}
        priceLabel={
          giftTargetDecoration ? `${giftTargetDecoration.price_coins} Coins` : ''
        }
        priceCoins={giftTargetDecoration?.price_coins}
        userCoins={coins}
        reducedMotion={reducedMotion}
        onClose={() => setGiftTargetDecoration(null)}
        onConfirmGift={async ({ recipient, message, idempotencyKey, selectedItemId }) => {
          const finalItemId = selectedItemId || giftTargetDecoration?.id;
          if (!finalItemId) return;
          if (onGiftDecoration) {
            await onGiftDecoration({
              decorationId: finalItemId,
              recipientUserId: recipient.id,
              message,
              idempotencyKey,
            });
          } else {
            await giftShopItem({
              itemType: 'decoration',
              itemId: finalItemId,
              recipientUserId: recipient.id,
              message,
              idempotencyKey,
            });
          }
          setGiftTargetDecoration(null);
          handleClosePopup();
        }}
      />

      <GiftHistoryModal
        open={giftHistoryOpen}
        currentUserId={profile.id}
        gifts={gifts}
        catalog={decorations}
        reducedMotion={reducedMotion}
        onClose={() => setGiftHistoryOpen(false)}
        onReceiveGift={onReceiveGift}
        onOpenPopupForGift={
          onOpenGiftPopup
            ? (g) => {
                setGiftHistoryOpen(false);
                onOpenGiftPopup(g);
              }
            : undefined
        }
      />
    </div>
  );
};
